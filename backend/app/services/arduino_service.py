import asyncio
import json
import logging
import math
import random
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from typing import Any

from app.database.database import Database, utc_now_iso
from app.models.sensor import OperationMode, SensorReading
from app.models.system import HardwareConfig, NotificationPreferences, ThresholdConfig
from app.services.alert_service import AlertService
from app.services.sensor_service import SensorService
from app.websocket.manager import WebSocketManager

logger = logging.getLogger(__name__)


class ProtocolParseError(ValueError):
    """Raised when an incoming hardware message cannot be parsed or validated."""


class ProtocolParser(ABC):
    """Abstract message parser for Arduino-to-Raspberry Pi communication."""

    @abstractmethod
    def parse(self, raw_payload: str, source_mode: OperationMode) -> list[SensorReading]:
        raise NotImplementedError


def _validate_finite_float(val: Any, field_name: str) -> float:
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        raise ProtocolParseError(f"Invalid numeric field '{field_name}': {val!r}")
    num = float(val)
    if not math.isfinite(num):
        raise ProtocolParseError(f"Non-finite value for '{field_name}': {val!r}")
    return num


class JsonLineParser(ProtocolParser):
    """Parses JSON telemetry lines (single sensor object or combined sensor frame)."""

    def parse(self, raw_payload: str, source_mode: OperationMode) -> list[SensorReading]:
        try:
            data = json.loads(raw_payload)
        except json.JSONDecodeError as exc:
            raise ProtocolParseError(f"Malformed JSON payload: {exc}") from exc

        if not isinstance(data, dict):
            raise ProtocolParseError("JSON payload must be an object.")

        ts = str(data.get("timestamp") or utc_now_iso())

        # Format A: single sensor reading {"sensor": "temperature", "value": 23.5, "unit": "C"}
        if "sensor" in data:
            return [self._parse_single(data, ts, source_mode)]

        # Format B: combined frame {"temperature": 23.5, "humidity": 48.0, "gas_raw": 150, "motion": false}
        readings: list[SensorReading] = []
        if "temperature" in data and data["temperature"] is not None:
            temp = _validate_finite_float(data["temperature"], "temperature")
            readings.append(
                SensorReading(
                    sensor="temperature",
                    value=round(temp, 2),
                    unit=str(data.get("temperature_unit", "C")),
                    timestamp=ts,
                    source_mode=source_mode,
                )
            )
        if "humidity" in data and data["humidity"] is not None:
            hum = _validate_finite_float(data["humidity"], "humidity")
            if hum < 0 or hum > 100:
                raise ProtocolParseError(f"Humidity out of bounds: {hum}")
            readings.append(
                SensorReading(
                    sensor="humidity",
                    value=round(hum, 2),
                    unit="%",
                    timestamp=ts,
                    source_mode=source_mode,
                )
            )
        if "gas_raw" in data or "gas" in data:
            raw_val = data.get("gas_raw", data.get("gas"))
            gas_num = _validate_finite_float(raw_val, "gas") if raw_val is not None else None
            detected = bool(data.get("gas_detected", False))
            readings.append(
                SensorReading(
                    sensor="gas",
                    value=gas_num,
                    raw_value=gas_num,
                    detected=detected,
                    unit="raw",
                    timestamp=ts,
                    source_mode=source_mode,
                )
            )
        if "motion" in data and data["motion"] is not None:
            motion_bool = bool(data["motion"])
            readings.append(
                SensorReading(
                    sensor="motion",
                    value=motion_bool,
                    detected=motion_bool,
                    unit="state",
                    timestamp=ts,
                    source_mode=source_mode,
                )
            )

        if not readings:
            raise ProtocolParseError("JSON payload contained no recognized sensor fields.")
        return readings

    @staticmethod
    def _parse_single(data: dict[str, Any], ts: str, source_mode: OperationMode) -> SensorReading:
        sensor = data.get("sensor")
        if sensor == "temperature":
            val = _validate_finite_float(data.get("value"), "value")
            return SensorReading(
                sensor="temperature",
                value=round(val, 2),
                unit=str(data.get("unit", "C")),
                timestamp=ts,
                source_mode=source_mode,
            )
        if sensor == "humidity":
            val = _validate_finite_float(data.get("value"), "value")
            if val < 0 or val > 100:
                raise ProtocolParseError(f"Humidity out of bounds: {val}")
            return SensorReading(
                sensor="humidity",
                value=round(val, 2),
                unit=str(data.get("unit", "%")),
                timestamp=ts,
                source_mode=source_mode,
            )
        if sensor == "gas":
            raw_candidate = data.get("raw_value", data.get("value"))
            raw_val = (
                _validate_finite_float(raw_candidate, "raw_value")
                if raw_candidate is not None
                else None
            )
            detected = (
                bool(data["detected"])
                if "detected" in data and data["detected"] is not None
                else None
            )
            if raw_val is None and detected is None:
                raise ProtocolParseError("Gas reading must include raw_value or detected state.")
            return SensorReading(
                sensor="gas",
                value=raw_val if raw_val is not None else detected,
                raw_value=raw_val,
                detected=detected,
                unit=str(data.get("unit", "raw")),
                timestamp=ts,
                source_mode=source_mode,
            )
        if sensor == "motion":
            raw_det = data.get("detected", data.get("value"))
            if raw_det is None:
                raise ProtocolParseError("Motion reading missing 'detected' or 'value'.")
            detected = bool(raw_det)
            return SensorReading(
                sensor="motion",
                value=detected,
                detected=detected,
                unit=str(data.get("unit", "state")),
                timestamp=ts,
                source_mode=source_mode,
            )
        raise ProtocolParseError(f"Unknown sensor identifier: {sensor!r}")


class KeyValueParser(ProtocolParser):
    """Parses delimiter-separated key=value frames, e.g. 'TEMP=23.4;HUM=48.1;GAS=145;MOTION=0'."""

    def parse(self, raw_payload: str, source_mode: OperationMode) -> list[SensorReading]:
        parts = [p.strip() for p in raw_payload.strip().split(";") if p.strip()]
        if not parts:
            raise ProtocolParseError("Empty key-value frame.")

        mapped: dict[str, Any] = {}
        for part in parts:
            if "=" not in part:
                raise ProtocolParseError(f"Invalid key-value token: {part!r}")
            k, v = part.split("=", 1)
            key = k.strip().upper()
            val = v.strip()
            if key in ("TEMP", "TEMPERATURE"):
                mapped["temperature"] = float(val)
            elif key in ("HUM", "HUMIDITY"):
                mapped["humidity"] = float(val)
            elif key in ("GAS", "GAS_RAW"):
                mapped["gas_raw"] = float(val)
            elif key == "GAS_DETECTED":
                mapped["gas_detected"] = val.lower() in ("1", "true", "yes", "on")
            elif key == "MOTION":
                mapped["motion"] = val.lower() in ("1", "true", "yes", "on")

        return JsonLineParser().parse(json.dumps(mapped), source_mode)


class HardwareTransport(ABC):
    """Abstract transport layer for Mock, Serial, or future MQTT sensor streams."""

    @abstractmethod
    async def start(self) -> None:
        raise NotImplementedError

    @abstractmethod
    async def stop(self) -> None:
        raise NotImplementedError

    @abstractmethod
    async def next_payload(self) -> str | None:
        """Yield the next raw payload string, or None when idle/disconnected."""
        raise NotImplementedError


class MockHardwareTransport(HardwareTransport):
    """Realistic Smart Home telemetry simulator with on-demand fault/event triggers."""

    def __init__(self, interval_seconds: float = 3.0) -> None:
        self.interval_seconds = interval_seconds
        self._running = False
        self._rng = random.Random()
        self._temp = 23.2
        self._humidity = 46.5
        self._gas_raw = 142.0
        self._gas_override_ticks = 0
        self._temp_override: float | None = None
        self._humidity_override: float | None = None
        self._disconnected = False
        self._disconnect_ticks = 0
        self._tick = 0
        self._trigger_queue: asyncio.Queue[str] = asyncio.Queue()

    async def start(self) -> None:
        self._running = True

    async def stop(self) -> None:
        self._running = False

    def enqueue_scenario(self, scenario: str) -> None:
        self._trigger_queue.put_nowait(scenario)

    async def next_payload(self) -> str | None:
        if not self._running:
            return None

        scenario: str | None = None
        try:
            scenario = await asyncio.wait_for(
                self._trigger_queue.get(), timeout=self.interval_seconds
            )
        except asyncio.TimeoutError:
            scenario = None

        if not self._running:
            return None

        motion_detected = False

        if scenario == "gas_spike":
            self._gas_raw = 560.0
            self._gas_override_ticks = 4
        elif scenario == "motion":
            motion_detected = True
        elif scenario == "temp_high":
            self._temp_override = 34.5
        elif scenario == "temp_low":
            self._temp_override = 11.2
        elif scenario == "humidity_high":
            self._humidity_override = 82.0
        elif scenario == "arduino_disconnect":
            self._disconnected = True
            self._disconnect_ticks = 999
        elif scenario == "arduino_reconnect":
            self._disconnected = False
            self._disconnect_ticks = 0
        elif scenario == "reset_normal":
            self._disconnected = False
            self._disconnect_ticks = 0
            self._temp = 23.0
            self._humidity = 47.0
            self._gas_raw = 140.0
            self._gas_override_ticks = 0
            self._temp_override = None
            self._humidity_override = None

        if self._disconnected:
            if self._disconnect_ticks > 0:
                self._disconnect_ticks -= 1
            return None

        self._tick += 1

        # Occasional natural disconnection simulation (rare: ~every 180 ticks for 2 ticks)
        if scenario is None and self._tick % 180 == 0:
            self._disconnected = True
            self._disconnect_ticks = 2
            return None

        if self._temp_override is not None:
            self._temp = self._temp_override + self._rng.uniform(-0.2, 0.2)
        else:
            self._temp = max(17.0, min(28.5, self._temp + self._rng.uniform(-0.25, 0.25)))

        if self._humidity_override is not None:
            self._humidity = self._humidity_override + self._rng.uniform(-0.5, 0.5)
        else:
            self._humidity = max(32.0, min(65.0, self._humidity + self._rng.uniform(-0.6, 0.6)))

        if self._gas_override_ticks > 0:
            self._gas_override_ticks -= 1
            self._gas_raw = max(430.0, self._gas_raw + self._rng.uniform(-10.0, 15.0))
        else:
            # Rare natural gas excursion
            if scenario is None and self._tick % 120 == 0:
                self._gas_raw = 465.0
                self._gas_override_ticks = 2
            else:
                self._gas_raw = max(110.0, min(210.0, self._gas_raw + self._rng.uniform(-6.0, 6.0)))

        if scenario is None and self._rng.random() < 0.08:
            motion_detected = True

        frame = {
            "temperature": round(self._temp, 1),
            "humidity": round(self._humidity, 1),
            "gas_raw": round(self._gas_raw, 1),
            "gas_detected": self._gas_raw >= 400.0,
            "motion": motion_detected,
            "timestamp": utc_now_iso(),
        }
        return json.dumps(frame)


class SerialHardwareTransport(HardwareTransport):
    """Raspberry Pi 4 USB/UART serial transport for real Arduino hardware."""

    def __init__(self, port: str, baudrate: int) -> None:
        self.port = port
        self.baudrate = baudrate
        self._running = False
        self._serial: Any = None

    async def start(self) -> None:
        self._running = True
        self._open_serial()

    def _open_serial(self) -> None:
        try:
            import serial  # type: ignore

            self._serial = serial.Serial(self.port, self.baudrate, timeout=1.0)
            logger.info("Opened serial port %s @ %d baud", self.port, self.baudrate)
        except Exception as exc:
            self._serial = None
            logger.warning("Serial port %s unavailable: %s", self.port, exc)

    async def stop(self) -> None:
        self._running = False
        if self._serial is not None:
            try:
                self._serial.close()
            except Exception:
                pass
            self._serial = None

    async def next_payload(self) -> str | None:
        if not self._running:
            return None
        if self._serial is None:
            await asyncio.sleep(3.0)
            self._open_serial()
            return None

        loop = asyncio.get_running_loop()
        try:
            line = await loop.run_in_executor(None, self._read_line_sync)
            return line
        except Exception as exc:
            logger.warning("Serial read error on %s: %s", self.port, exc)
            try:
                self._serial.close()
            except Exception:
                pass
            self._serial = None
            await asyncio.sleep(2.0)
            return None

    def _read_line_sync(self) -> str | None:
        if self._serial is None:
            return None
        raw = self._serial.readline()
        if not raw:
            return None
        text = raw.decode("utf-8", errors="replace").strip()
        return text or None


class MqttHardwareTransport(HardwareTransport):
    """Configurable MQTT transport stub ready for future broker integration."""

    def __init__(self, host: str, port: int, topic_prefix: str) -> None:
        self.host = host
        self.port = port
        self.topic_prefix = topic_prefix
        self._running = False
        self._queue: asyncio.Queue[str] = asyncio.Queue()

    async def start(self) -> None:
        self._running = True
        logger.info(
            "MQTT transport configured for %s:%d (topic %s/#). Waiting for broker integration.",
            self.host,
            self.port,
            self.topic_prefix,
        )

    async def stop(self) -> None:
        self._running = False

    async def next_payload(self) -> str | None:
        if not self._running:
            return None
        try:
            return await asyncio.wait_for(self._queue.get(), timeout=2.0)
        except asyncio.TimeoutError:
            return None


class ArduinoService:
    """Orchestrates hardware/mock transport, message parsing, and heartbeat watchdog."""

    def __init__(
        self,
        db: Database,
        ws_manager: WebSocketManager,
        sensor_service: SensorService,
        alert_service: AlertService,
        initial_mode: OperationMode,
        hardware_config: HardwareConfig,
        thresholds: ThresholdConfig,
        notifications: NotificationPreferences,
    ) -> None:
        self.db = db
        self.ws_manager = ws_manager
        self.sensor_service = sensor_service
        self.alert_service = alert_service
        self.mode: OperationMode = initial_mode
        self.hardware_config = hardware_config
        self.thresholds = thresholds
        self.notifications = notifications

        self.arduino_connected = False
        self.last_message_at: datetime | None = None
        self.last_message_iso: str | None = None
        self._consecutive_parse_errors = 0
        self._transport: HardwareTransport | None = None
        self._parser: ProtocolParser = self._build_parser(hardware_config.protocol)
        self._tasks: list[asyncio.Task[Any]] = []
        self._running = False

    @staticmethod
    def _build_parser(protocol: str) -> ProtocolParser:
        if protocol == "kv":
            return KeyValueParser()
        return JsonLineParser()

    def _build_transport(self) -> HardwareTransport:
        if self.mode == "mock":
            return MockHardwareTransport(interval_seconds=3.0)
        if self.hardware_config.transport == "mqtt":
            return MqttHardwareTransport(
                self.hardware_config.mqtt_broker_host,
                self.hardware_config.mqtt_broker_port,
                self.hardware_config.mqtt_topic_prefix,
            )
        return SerialHardwareTransport(
            self.hardware_config.serial_port,
            self.hardware_config.serial_baudrate,
        )

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        self._parser = self._build_parser(self.hardware_config.protocol)
        self._transport = self._build_transport()
        await self._transport.start()
        self._tasks = [
            asyncio.create_task(self._reader_loop(), name="arduino-reader"),
            asyncio.create_task(self._watchdog_loop(), name="arduino-watchdog"),
        ]

    async def stop(self) -> None:
        self._running = False
        if self._transport is not None:
            await self._transport.stop()
            self._transport = None
        for task in self._tasks:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        self._tasks.clear()

    async def reconfigure(
        self,
        mode: OperationMode,
        hardware_config: HardwareConfig,
        thresholds: ThresholdConfig,
        notifications: NotificationPreferences,
    ) -> None:
        """Apply updated runtime configuration cleanly without mixing mock & hardware data."""
        mode_or_transport_changed = (
            mode != self.mode
            or hardware_config.transport != self.hardware_config.transport
            or hardware_config.serial_port != self.hardware_config.serial_port
            or hardware_config.serial_baudrate != self.hardware_config.serial_baudrate
            or hardware_config.mqtt_broker_host != self.hardware_config.mqtt_broker_host
        )
        self.thresholds = thresholds
        self.notifications = notifications
        self.hardware_config = hardware_config
        self._parser = self._build_parser(hardware_config.protocol)

        if mode_or_transport_changed:
            await self.stop()
            self.mode = mode
            self.arduino_connected = False
            self.last_message_at = None
            self.last_message_iso = None
            self.sensor_service.reset_for_mode(mode)
            await self.db.insert_system_event(
                event_type="mode_change",
                source="system",
                status=mode,
                message=f"Switched operation mode to {mode.upper()}.",
                source_mode=mode,
            )
            await self.start()
            await self.ws_manager.broadcast(
                {
                    "type": "system_status",
                    "mode": self.mode,
                    "arduino_connected": self.arduino_connected,
                    "timestamp": utc_now_iso(),
                }
            )

    def trigger_mock(self, scenario: str) -> None:
        if self.mode != "mock" or not isinstance(self._transport, MockHardwareTransport):
            raise RuntimeError("Mock triggers are only available in MOCK MODE.")
        self._transport.enqueue_scenario(scenario)

    async def ingest_raw_payload(self, raw_payload: str) -> None:
        """Validate and process one incoming raw message from any transport."""
        try:
            readings = self._parser.parse(raw_payload, self.mode)
            self._consecutive_parse_errors = 0
        except ProtocolParseError as exc:
            self._consecutive_parse_errors += 1
            logger.warning("Invalid Arduino message ignored: %s", exc)
            if self._consecutive_parse_errors >= 3:
                await self.alert_service.create_system_alert(
                    alert_type="communication_instability",
                    source_sensor="arduino",
                    title="Communication Instability",
                    description=f"Repeated invalid frames received from Arduino: {exc}",
                    source_mode=self.mode,
                    prefs=self.notifications,
                    severity="warning",
                    category="WARNING",
                )
            return

        now_dt = datetime.now(timezone.utc)
        was_disconnected = not self.arduino_connected
        self.arduino_connected = True
        self.last_message_at = now_dt
        self.last_message_iso = utc_now_iso()

        if was_disconnected:
            await self.db.insert_system_event(
                event_type="connection",
                source="arduino",
                status="online",
                message=f"Arduino communication established ({self.mode} mode).",
                source_mode=self.mode,
            )
            await self.ws_manager.broadcast(
                {
                    "type": "system_status",
                    "mode": self.mode,
                    "arduino_connected": True,
                    "timestamp": self.last_message_iso,
                }
            )

        for reading in readings:
            await self.sensor_service.process_reading(
                reading, self.thresholds, self.notifications
            )

    async def _reader_loop(self) -> None:
        while self._running and self._transport is not None:
            try:
                payload = await self._transport.next_payload()
                if payload:
                    await self.ingest_raw_payload(payload)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.exception("Unexpected error in Arduino reader loop: %s", exc)
                await asyncio.sleep(1.0)

    async def _watchdog_loop(self) -> None:
        while self._running:
            try:
                await asyncio.sleep(2.0)
                if not self.arduino_connected or self.last_message_at is None:
                    continue
                elapsed = (datetime.now(timezone.utc) - self.last_message_at).total_seconds()
                if elapsed > self.hardware_config.heartbeat_timeout_seconds:
                    self.arduino_connected = False
                    await self.sensor_service.mark_all_offline()
                    await self.db.insert_system_event(
                        event_type="disconnection",
                        source="arduino",
                        status="offline",
                        message=f"No telemetry received from Arduino for {int(elapsed)}s.",
                        source_mode=self.mode,
                    )
                    await self.alert_service.create_system_alert(
                        alert_type="arduino_disconnected",
                        source_sensor="arduino",
                        title="Arduino Disconnected",
                        description=(
                            f"Lost communication with Arduino ({self.mode} mode). "
                            f"No data received for {int(elapsed)} seconds."
                        ),
                        source_mode=self.mode,
                        prefs=self.notifications,
                        severity="warning",
                        category="SYSTEM",
                    )
                    await self.ws_manager.broadcast(
                        {
                            "type": "system_status",
                            "mode": self.mode,
                            "arduino_connected": False,
                            "timestamp": utc_now_iso(),
                        }
                    )
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.exception("Watchdog error: %s", exc)
