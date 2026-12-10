import json
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.api import alerts, camera, sensors, system
from app.config import settings
from app.database.database import Database, utc_now_iso
from app.models.system import (
    CameraConfig,
    HardwareConfig,
    NotificationPreferences,
    RuntimeSettings,
    ThresholdConfig,
)
from app.services.alert_service import AlertService
from app.services.arduino_service import ArduinoService
from app.services.camera_service import CameraService
from app.services.notification_service import NotificationService
from app.services.sensor_service import SensorService
from app.state import AppServices
from app.websocket.manager import WebSocketManager

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)


def _default_runtime_settings() -> RuntimeSettings:
    return RuntimeSettings(
        operation_mode=settings.OPERATION_MODE,
        thresholds=ThresholdConfig(
            temp_min=settings.TEMP_MIN_THRESHOLD,
            temp_max=settings.TEMP_MAX_THRESHOLD,
            humidity_min=settings.HUMIDITY_MIN_THRESHOLD,
            humidity_max=settings.HUMIDITY_MAX_THRESHOLD,
            gas_raw_threshold=settings.GAS_RAW_THRESHOLD,
        ),
        notifications=NotificationPreferences(
            cooldown_seconds=settings.ALERT_COOLDOWN_SECONDS,
        ),
        hardware=HardwareConfig(
            transport=settings.HARDWARE_TRANSPORT,
            protocol=settings.HARDWARE_PROTOCOL,
            serial_port=settings.SERIAL_PORT,
            serial_baudrate=settings.SERIAL_BAUDRATE,
            mqtt_broker_host=settings.MQTT_BROKER_HOST,
            mqtt_broker_port=settings.MQTT_BROKER_PORT,
            mqtt_topic_prefix=settings.MQTT_TOPIC_PREFIX,
            heartbeat_timeout_seconds=settings.HEARTBEAT_TIMEOUT_SECONDS,
        ),
        camera=CameraConfig(
            stream_url=settings.CAMERA_STREAM_URL or None,
            snapshot_url=settings.CAMERA_SNAPSHOT_URL or None,
            protocol=settings.CAMERA_PROTOCOL,
        ),
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    db = Database(settings.DATABASE_PATH)
    await db.connect()

    saved = await db.get_setting("runtime_settings")
    runtime_settings = (
        RuntimeSettings.model_validate(saved) if saved else _default_runtime_settings()
    )

    if runtime_settings.operation_mode == "mock":
        await db.seed_mock_history_if_empty()

    ws_manager = WebSocketManager()
    notification_service = NotificationService(db=db, ws_manager=ws_manager)
    alert_service = AlertService(
        db=db, ws_manager=ws_manager, notification_service=notification_service
    )
    sensor_service = SensorService(
        db=db,
        ws_manager=ws_manager,
        alert_service=alert_service,
        initial_mode=runtime_settings.operation_mode,
    )
    camera_service = CameraService(
        ws_manager=ws_manager, initial_config=runtime_settings.camera
    )
    arduino_service = ArduinoService(
        db=db,
        ws_manager=ws_manager,
        sensor_service=sensor_service,
        alert_service=alert_service,
        initial_mode=runtime_settings.operation_mode,
        hardware_config=runtime_settings.hardware,
        thresholds=runtime_settings.thresholds,
        notifications=runtime_settings.notifications,
    )

    app.state.services = AppServices(
        db=db,
        ws_manager=ws_manager,
        notification_service=notification_service,
        alert_service=alert_service,
        sensor_service=sensor_service,
        camera_service=camera_service,
        arduino_service=arduino_service,
        runtime_settings=runtime_settings,
        started_at=datetime.now(timezone.utc),
    )

    await arduino_service.start()
    try:
        yield
    finally:
        await arduino_service.stop()
        await db.close()


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Real-time Smart Home IoT Monitoring Backend for Raspberry Pi 4 & Arduino.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(system.router)
app.include_router(sensors.router)
app.include_router(alerts.router)
app.include_router(camera.router)


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    services: AppServices = app.state.services
    await services.ws_manager.connect(websocket)

    try:
        sensors_payload = services.sensor_service.get_all_snapshots(
            services.arduino_service.arduino_connected
        )
        alerts_payload = await services.alert_service.list_alerts(
            source_mode=services.runtime_settings.operation_mode,
            limit=50,
        )
        camera_payload = await services.camera_service.get_status()
        await services.ws_manager.send_personal(
            websocket,
            {
                "type": "initial_state",
                "mode": services.runtime_settings.operation_mode,
                "arduino_connected": services.arduino_service.arduino_connected,
                "sensors": {
                    k: v.model_dump() for k, v in sensors_payload.sensors.items()
                },
                "alerts": [a.model_dump() for a in alerts_payload.alerts],
                "camera": camera_payload.model_dump(),
                "timestamp": utc_now_iso(),
            },
        )

        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
                if isinstance(msg, dict) and msg.get("type") == "ping":
                    await services.ws_manager.send_personal(
                        websocket,
                        {"type": "pong", "timestamp": utc_now_iso()},
                    )
            except json.JSONDecodeError:
                pass
    except WebSocketDisconnect:
        services.ws_manager.disconnect(websocket)
    except Exception:
        services.ws_manager.disconnect(websocket)
