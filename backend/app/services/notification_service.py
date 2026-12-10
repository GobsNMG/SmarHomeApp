import logging
import httpx

from app.database.database import Database
from app.models.alert import AlertRecord
from app.models.system import NotificationPreferences
from app.websocket.manager import WebSocketManager

logger = logging.getLogger(__name__)
EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


class NotificationService:
    """Dispatches real-time WebSocket alert events and Expo Push Notifications."""

    def __init__(self, db: Database, ws_manager: WebSocketManager) -> None:
        self.db = db
        self.ws_manager = ws_manager

    async def register_token(self, token: str, platform: str = "android") -> None:
        await self.db.register_push_token(token, platform)

    async def notify_alert(self, alert: AlertRecord, prefs: NotificationPreferences) -> None:
        """Broadcast alert over WebSocket and optionally send Expo Push notification."""
        await self.ws_manager.broadcast(
            {
                "type": "alert_created",
                "alert": alert.model_dump(),
            }
        )

        if not prefs.enabled:
            return

        category_allowed = (
            (alert.category == "CRITICAL" and prefs.critical_enabled)
            or (alert.category == "WARNING" and prefs.warning_enabled)
            or (alert.category == "MOTION" and prefs.motion_enabled)
            or (alert.category == "SYSTEM" and prefs.system_enabled)
        )
        if not category_allowed:
            return

        # Prioritize push notifications for critical alerts and enabled categories
        tokens = await self.db.list_push_tokens()
        expo_tokens = [t for t in tokens if t.startswith("ExponentPushToken[") or t.startswith("ExpoPushToken[")]
        if not expo_tokens:
            return

        messages = [
            {
                "to": token,
                "sound": "default",
                "priority": "high" if alert.severity == "critical" else "default",
                "title": f"[{alert.category}] {alert.title}",
                "body": alert.description,
                "data": {
                    "alertId": alert.id,
                    "category": alert.category,
                    "severity": alert.severity,
                    "sourceSensor": alert.source_sensor,
                },
            }
            for token in expo_tokens
        ]

        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                await client.post(EXPO_PUSH_URL, json=messages)
        except Exception as exc:
            logger.warning("Failed to send Expo push notification: %s", exc)
