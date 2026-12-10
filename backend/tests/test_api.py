import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings
from app.main import app
from app.services.arduino_service import JsonLineParser, KeyValueParser, ProtocolParseError


@pytest.fixture()
def client(tmp_path: Path):
    original_db = settings.DATABASE_PATH
    original_mode = settings.OPERATION_MODE
    settings.DATABASE_PATH = str(tmp_path / "test_smarthome.db")
    settings.OPERATION_MODE = "mock"
    with TestClient(app) as test_client:
        yield test_client
    settings.DATABASE_PATH = original_db
    settings.OPERATION_MODE = original_mode


def test_health_and_system_status(client: TestClient):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["mode"] == "mock"

    sys_status = client.get("/api/system/status")
    assert sys_status.status_code == 200
    body = sys_status.json()
    assert body["raspberry_pi_online"] is True
    assert body["mode"] == "mock"
    assert "overall_status" in body


def test_camera_unconfigured_by_default(client: TestClient):
    resp = client.get("/api/camera/status")
    assert resp.status_code == 200
    data = resp.json()
    assert data["configured"] is False
    assert data["status"] == "not_connected"
    assert data["stream_url"] is None


def test_sensors_and_individual_endpoints(client: TestClient):
    all_resp = client.get("/api/sensors")
    assert all_resp.status_code == 200
    sensors = all_resp.json()["sensors"]
    assert set(sensors.keys()) == {"temperature", "humidity", "gas", "motion"}
    assert sensors["gas"]["unit"] == "raw"

    for name in ("temperature", "humidity", "gas", "motion"):
        detail = client.get(f"/api/sensors/{name}")
        assert detail.status_code == 200
        assert detail.json()["snapshot"]["sensor"] == name


def test_history_ranges(client: TestClient):
    for r in ("1h", "24h", "7d", "30d"):
        resp = client.get(f"/api/history?range={r}")
        assert resp.status_code == 200
        body = resp.json()
        assert body["range"] == r
        assert len(body["temperature"]) > 0
        assert len(body["humidity"]) > 0
        assert len(body["gas"]) > 0


def test_alert_deduplication_cooldown_and_actions(client: TestClient):
    import asyncio

    services = app.state.services
    # Ensure Arduino ingests a gas spike twice; second must be deduplicated
    payload = json.dumps({"sensor": "gas", "raw_value": 550.0, "detected": True, "unit": "raw"})
    asyncio.run(services.arduino_service.ingest_raw_payload(payload))
    asyncio.run(services.arduino_service.ingest_raw_payload(payload))

    alerts_resp = client.get("/api/alerts?category=CRITICAL&sensor=gas")
    assert alerts_resp.status_code == 200
    alerts_data = alerts_resp.json()
    gas_alerts = [a for a in alerts_data["alerts"] if a["type"] == "gas_threshold_exceeded"]
    assert len(gas_alerts) == 1
    alert_id = gas_alerts[0]["id"]
    assert gas_alerts[0]["is_read"] is False
    assert gas_alerts[0]["is_resolved"] is False

    read_resp = client.post(f"/api/alerts/{alert_id}/read")
    assert read_resp.status_code == 200
    assert read_resp.json()["alert"]["is_read"] is True

    resolve_resp = client.post(f"/api/alerts/{alert_id}/resolve")
    assert resolve_resp.status_code == 200
    assert resolve_resp.json()["alert"]["is_resolved"] is True

    # Triggering again immediately should still respect cooldown
    asyncio.run(services.arduino_service.ingest_raw_payload(payload))
    alerts_after = client.get("/api/alerts?category=CRITICAL&sensor=gas").json()["alerts"]
    assert len([a for a in alerts_after if a["type"] == "gas_threshold_exceeded"]) == 1


def test_protocol_parsers_and_validation():
    json_parser = JsonLineParser()
    readings = json_parser.parse(
        '{"temperature": 24.1, "humidity": 51.0, "gas_raw": 190, "motion": true}',
        "hardware",
    )
    assert len(readings) == 4
    assert readings[0].sensor == "temperature" and readings[0].value == 24.1
    assert readings[2].sensor == "gas" and readings[2].unit == "raw"
    assert readings[3].sensor == "motion" and readings[3].detected is True

    kv_parser = KeyValueParser()
    kv_readings = kv_parser.parse("TEMP=21.8;HUM=44.5;GAS=165;MOTION=0", "hardware")
    assert len(kv_readings) == 4
    assert kv_readings[0].value == 21.8
    assert kv_readings[3].detected is False

    with pytest.raises(ProtocolParseError):
        json_parser.parse("not-valid-json", "hardware")

    with pytest.raises(ProtocolParseError):
        json_parser.parse('{"sensor": "humidity", "value": 150}', "hardware")


def test_mode_isolation_and_mock_trigger_disabled_in_hardware(client: TestClient):
    # Switch to hardware mode
    update = client.put("/api/settings", json={"operation_mode": "hardware"})
    assert update.status_code == 200
    assert update.json()["operation_mode"] == "hardware"

    # Mock trigger must fail in hardware mode
    trigger = client.post("/api/system/mock/trigger", json={"scenario": "gas_spike"})
    assert trigger.status_code == 400

    # History in hardware mode must not expose mock history
    hist = client.get("/api/history?range=24h").json()
    assert hist["mode"] == "hardware"
    assert len(hist["temperature"]) == 0


def test_websocket_initial_state_and_ping(client: TestClient):
    with client.websocket_connect("/ws") as ws:
        initial = ws.receive_json()
        assert initial["type"] == "initial_state"
        assert "sensors" in initial
        assert "camera" in initial

        ws.send_json({"type": "ping"})
        while True:
            msg = ws.receive_json()
            if msg.get("type") == "pong":
                assert "timestamp" in msg
                break
