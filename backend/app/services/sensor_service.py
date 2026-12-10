from datetime import datetime, timedelta, timezone

from app.database.database import Database, RANGE_DELTAS, utc_now_iso
from app.models.sensor import (
    HistoryResponse,
    OperationMode,
    SensorDetailResponse,
    SensorName,
    SensorReading,
    SensorsCollectionResponse,
    SensorSnapshot,
    SensorStatus,
    SensorUpdateMessage,
    TimeRange,
)
from app.models.system import NotificationPreferences, ThresholdConfig
from app.services.alert_service import AlertService
from app.websocket.manager import WebSocketManager

DEFAULT_UNITS: dict[SensorName, str] = {
    "temperature": "C",
    "humidity": "%",
    "gas": "raw",
    "motion": "state",
}


class SensorService:
    """Validates, stores, evaluates, and broadcasts sensor telemetry."""

    def __init__(
        self,
        db: Database,
        ws_manager: WebSocketManager,
        alert_service: AlertService,
        initial_mode: OperationMode = "mock",
    ) -> None:
        self.db = db
        self.ws_manager = ws_manager
        self.alert_service = alert_service
        self._mode: OperationMode = initial_mode
        self._snapshots: dict[SensorName, SensorSnapshot] = self._empty_snapshots(initial_mode)

    @staticmethod
    def _empty_snapshots(mode: OperationMode) -> dict[SensorName, SensorSnapshot]:
        return {
            name: SensorSnapshot(
                sensor=name,
                online=False,
                status="offline",
                value=None,
                raw_value=None,
                detected=None,
                unit=DEFAULT_UNITS[name],
                last_updated=None,
                min_value=None,
                max_value=None,
                avg_value=None,
                source_mode=mode,
            )
            for name in ("temperature", "humidity", "gas", "motion")
        }

    def reset_for_mode(self, mode: OperationMode) -> None:
        """Reset live snapshot cache when switching between mock and hardware modes."""
        self._mode = mode
        self._snapshots = self._empty_snapshots(mode)

    @staticmethod
    def evaluate_status(reading: SensorReading, thresholds: ThresholdConfig) -> SensorStatus:
        if reading.sensor == "temperature" and isinstance(reading.value, (int, float)):
            val = float(reading.value)
            if val > thresholds.temp_max or val < thresholds.temp_min:
                return "warning"
            return "normal"

        if reading.sensor == "humidity" and isinstance(reading.value, (int, float)):
            val = float(reading.value)
            if val > thresholds.humidity_max or val < thresholds.humidity_min:
                return "warning"
            return "normal"

        if reading.sensor == "gas":
            is_critical = bool(reading.detected) or (
                reading.raw_value is not None and reading.raw_value >= thresholds.gas_raw_threshold
            )
            return "critical" if is_critical else "normal"

        if reading.sensor == "motion":
            return "normal"

        return "normal"

    async def process_reading(
        self,
        reading: SensorReading,
        thresholds: ThresholdConfig,
        prefs: NotificationPreferences,
    ) -> SensorSnapshot:
        """Persist a validated sensor reading, update live state, and broadcast over WebSocket."""
        if reading.source_mode != self._mode:
            # Strict isolation: ignore telemetry that does not match active operation mode
            return self._snapshots[reading.sensor]

        computed_status = self.evaluate_status(reading, thresholds)
        normalized = reading.model_copy(update={"status": computed_status})

        await self.db.insert_reading(normalized)
        stats = await self.db.get_sensor_stats(normalized.sensor, self._mode)

        snapshot = SensorSnapshot(
            sensor=normalized.sensor,
            online=True,
            status=computed_status,
            value=normalized.value,
            raw_value=normalized.raw_value,
            detected=normalized.detected,
            unit=normalized.unit,
            last_updated=normalized.timestamp,
            min_value=stats["min"] if isinstance(stats["min"], (int, float)) else None,
            max_value=stats["max"] if isinstance(stats["max"], (int, float)) else None,
            avg_value=stats["avg"] if isinstance(stats["avg"], (int, float)) else None,
            source_mode=self._mode,
        )
        self._snapshots[normalized.sensor] = snapshot

        ws_msg = SensorUpdateMessage(
            sensor=normalized.sensor,
            value=normalized.value,
            raw_value=normalized.raw_value,
            detected=normalized.detected,
            unit=normalized.unit,
            status=computed_status,
            online=True,
            timestamp=normalized.timestamp,
        )
        await self.ws_manager.broadcast(ws_msg.model_dump())

        await self.alert_service.evaluate_sensor_reading(normalized, thresholds, prefs)
        return snapshot

    async def mark_all_offline(self) -> None:
        """Mark all sensor snapshots offline when Arduino communication drops."""
        now = utc_now_iso()
        for name, snap in self._snapshots.items():
            if snap.online:
                updated = snap.model_copy(update={"online": False, "status": "offline"})
                self._snapshots[name] = updated
                ws_msg = SensorUpdateMessage(
                    sensor=name,
                    value=updated.value,
                    raw_value=updated.raw_value,
                    detected=updated.detected,
                    unit=updated.unit,
                    status="offline",
                    online=False,
                    timestamp=now,
                )
                await self.ws_manager.broadcast(ws_msg.model_dump())

    def get_all_snapshots(self, arduino_connected: bool) -> SensorsCollectionResponse:
        return SensorsCollectionResponse(
            mode=self._mode,
            arduino_connected=arduino_connected,
            sensors=dict(self._snapshots),
            timestamp=utc_now_iso(),
        )

    async def get_sensor_detail(self, sensor: SensorName) -> SensorDetailResponse:
        snapshot = self._snapshots[sensor]
        stats = await self.db.get_sensor_stats(sensor, self._mode)
        recent = await self.db.get_history_series(sensor, self._mode, "24h", max_points=60)
        motion_events = (
            await self.db.get_motion_events(self._mode, "24h", limit=30)
            if sensor == "motion"
            else []
        )
        return SensorDetailResponse(
            snapshot=snapshot,
            stats=stats,
            recent_history=recent,
            motion_events=motion_events,
        )

    async def get_history(
        self, time_range: TimeRange, sensor: SensorName | None = None
    ) -> HistoryResponse:
        since = (
            datetime.now(timezone.utc) - RANGE_DELTAS[time_range]
        ).isoformat().replace("+00:00", "Z")

        temp = (
            await self.db.get_history_series("temperature", self._mode, time_range)
            if sensor in (None, "temperature")
            else []
        )
        hum = (
            await self.db.get_history_series("humidity", self._mode, time_range)
            if sensor in (None, "humidity")
            else []
        )
        gas = (
            await self.db.get_history_series("gas", self._mode, time_range)
            if sensor in (None, "gas")
            else []
        )
        motion_events = (
            await self.db.get_motion_events(self._mode, time_range)
            if sensor in (None, "motion")
            else []
        )
        sys_events = await self.db.list_system_events(self._mode, time_range)
        alerts = await self.db.list_alerts(
            source_mode=self._mode,
            sensor=sensor,
            since=since,
            limit=100,
        )

        return HistoryResponse(
            range=time_range,
            mode=self._mode,
            temperature=temp,
            humidity=hum,
            gas=gas,
            motion_events=motion_events,
            system_events=sys_events,
            alerts=[a.model_dump() for a in alerts],
        )
