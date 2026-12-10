import uuid
from datetime import datetime, timedelta, timezone

from app.database.database import Database, utc_now_iso
from app.models.alert import AlertCategory, AlertRecord, AlertsListResponse, AlertSeverity
from app.models.sensor import OperationMode, SensorReading
from app.models.system import NotificationPreferences, ThresholdConfig
from app.services.notification_service import NotificationService
from app.websocket.manager import WebSocketManager


class AlertService:
    """Centralized alert engine with deduplication and configurable cooldowns."""

    def __init__(
        self,
        db: Database,
        ws_manager: WebSocketManager,
        notification_service: NotificationService,
    ) -> None:
        self.db = db
        self.ws_manager = ws_manager
        self.notification_service = notification_service

    async def evaluate_sensor_reading(
        self,
        reading: SensorReading,
        thresholds: ThresholdConfig,
        prefs: NotificationPreferences,
    ) -> AlertRecord | None:
        """Inspect a validated sensor reading and create an alert if thresholds are breached."""
        if reading.sensor == "gas":
            is_gas_critical = bool(reading.detected) or (
                reading.raw_value is not None and reading.raw_value >= thresholds.gas_raw_threshold
            )
            if is_gas_critical:
                raw_desc = (
                    f"Raw sensor reading {reading.raw_value:.0f} exceeded threshold "
                    f"{thresholds.gas_raw_threshold:.0f}."
                    if reading.raw_value is not None
                    else "Gas sensor reported active detection state."
                )
                return await self.create_alert(
                    alert_type="gas_threshold_exceeded",
                    category="CRITICAL",
                    severity="critical",
                    title="Gas Detection Alert",
                    description=raw_desc,
                    source_sensor="gas",
                    fingerprint="gas:critical",
                    source_mode=reading.source_mode,
                    prefs=prefs,
                )
            return None

        if reading.sensor == "temperature" and isinstance(reading.value, (int, float)):
            temp = float(reading.value)
            if temp > thresholds.temp_max:
                return await self.create_alert(
                    alert_type="temperature_high",
                    category="WARNING",
                    severity="warning",
                    title="High Temperature Warning",
                    description=f"Temperature reached {temp:.1f}°C (max threshold {thresholds.temp_max:.1f}°C).",
                    source_sensor="temperature",
                    fingerprint="temperature:high",
                    source_mode=reading.source_mode,
                    prefs=prefs,
                )
            if temp < thresholds.temp_min:
                return await self.create_alert(
                    alert_type="temperature_low",
                    category="WARNING",
                    severity="warning",
                    title="Low Temperature Warning",
                    description=f"Temperature dropped to {temp:.1f}°C (min threshold {thresholds.temp_min:.1f}°C).",
                    source_sensor="temperature",
                    fingerprint="temperature:low",
                    source_mode=reading.source_mode,
                    prefs=prefs,
                )
            return None

        if reading.sensor == "humidity" and isinstance(reading.value, (int, float)):
            hum = float(reading.value)
            if hum > thresholds.humidity_max:
                return await self.create_alert(
                    alert_type="humidity_high",
                    category="WARNING",
                    severity="warning",
                    title="High Humidity Warning",
                    description=f"Humidity reached {hum:.1f}% (max threshold {thresholds.humidity_max:.1f}%).",
                    source_sensor="humidity",
                    fingerprint="humidity:high",
                    source_mode=reading.source_mode,
                    prefs=prefs,
                )
            if hum < thresholds.humidity_min:
                return await self.create_alert(
                    alert_type="humidity_low",
                    category="WARNING",
                    severity="warning",
                    title="Low Humidity Warning",
                    description=f"Humidity dropped to {hum:.1f}% (min threshold {thresholds.humidity_min:.1f}%).",
                    source_sensor="humidity",
                    fingerprint="humidity:low",
                    source_mode=reading.source_mode,
                    prefs=prefs,
                )
            return None

        if reading.sensor == "motion" and reading.detected:
            return await self.create_alert(
                alert_type="motion_detected",
                category="MOTION",
                severity="info",
                title="Motion Detected",
                description="Motion sensor detected movement in the monitored area.",
                source_sensor="motion",
                fingerprint="motion:detected",
                source_mode=reading.source_mode,
                prefs=prefs,
                allow_when_unresolved=True,
            )

        return None

    async def create_system_alert(
        self,
        alert_type: str,
        source_sensor: str,
        title: str,
        description: str,
        source_mode: OperationMode,
        prefs: NotificationPreferences,
        severity: AlertSeverity = "warning",
        category: AlertCategory = "SYSTEM",
    ) -> AlertRecord | None:
        return await self.create_alert(
            alert_type=alert_type,
            category=category,
            severity=severity,
            title=title,
            description=description,
            source_sensor=source_sensor,
            fingerprint=f"{category.lower()}:{alert_type}:{source_sensor}",
            source_mode=source_mode,
            prefs=prefs,
        )

    async def create_alert(
        self,
        alert_type: str,
        category: AlertCategory,
        severity: AlertSeverity,
        title: str,
        description: str,
        source_sensor: str,
        fingerprint: str,
        source_mode: OperationMode,
        prefs: NotificationPreferences,
        allow_when_unresolved: bool = False,
    ) -> AlertRecord | None:
        """Create alert if not deduplicated by active unresolved alert or cooldown period."""
        if not allow_when_unresolved:
            existing_active = await self.db.find_active_alert_by_fingerprint(fingerprint, source_mode)
            if existing_active is not None:
                return None

        latest = await self.db.get_latest_alert_by_fingerprint(fingerprint, source_mode)
        if latest is not None:
            latest_dt = datetime.fromisoformat(latest.timestamp.replace("Z", "+00:00"))
            cooldown_until = latest_dt + timedelta(seconds=prefs.cooldown_seconds)
            if datetime.now(timezone.utc) < cooldown_until:
                return None

        alert = AlertRecord(
            id=str(uuid.uuid4()),
            type=alert_type,
            category=category,
            severity=severity,
            title=title,
            description=description,
            timestamp=utc_now_iso(),
            source_sensor=source_sensor,
            is_read=False,
            is_resolved=False,
            resolved_at=None,
            source_mode=source_mode,
        )
        await self.db.insert_alert(alert, fingerprint)
        await self.notification_service.notify_alert(alert, prefs)
        return alert

    async def list_alerts(
        self,
        source_mode: OperationMode,
        severity: str | None = None,
        category: str | None = None,
        sensor: str | None = None,
        resolved: bool | None = None,
        unread_only: bool = False,
        limit: int = 100,
    ) -> AlertsListResponse:
        alerts = await self.db.list_alerts(
            source_mode=source_mode,
            severity=severity,
            category=category,
            sensor=sensor,
            resolved=resolved,
            unread_only=unread_only,
            limit=limit,
        )
        counts = await self.db.get_alert_counts(source_mode)
        return AlertsListResponse(
            alerts=alerts,
            total=len(alerts),
            unread_count=counts["unread_count"],
            unresolved_count=counts["unresolved_count"],
            active_critical_count=counts["active_critical_count"],
        )

    async def mark_read(self, alert_id: str) -> AlertRecord | None:
        alert = await self.db.mark_alert_read(alert_id)
        if alert:
            await self.ws_manager.broadcast({"type": "alert_updated", "alert": alert.model_dump()})
        return alert

    async def mark_all_read(self, source_mode: OperationMode) -> int:
        count = await self.db.mark_all_alerts_read(source_mode)
        if count > 0:
            await self.ws_manager.broadcast({"type": "alerts_cleared_unread", "count": count})
        return count

    async def mark_resolved(self, alert_id: str) -> AlertRecord | None:
        alert = await self.db.mark_alert_resolved(alert_id)
        if alert:
            await self.ws_manager.broadcast({"type": "alert_updated", "alert": alert.model_dump()})
        return alert
