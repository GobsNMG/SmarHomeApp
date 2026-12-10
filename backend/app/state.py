from dataclasses import dataclass
from datetime import datetime

from fastapi import Request

from app.database.database import Database
from app.models.system import RuntimeSettings
from app.services.alert_service import AlertService
from app.services.arduino_service import ArduinoService
from app.services.camera_service import CameraService
from app.services.notification_service import NotificationService
from app.services.sensor_service import SensorService
from app.websocket.manager import WebSocketManager


@dataclass
class AppServices:
    """Container holding active backend services on FastAPI app.state."""

    db: Database
    ws_manager: WebSocketManager
    notification_service: NotificationService
    alert_service: AlertService
    sensor_service: SensorService
    camera_service: CameraService
    arduino_service: ArduinoService
    runtime_settings: RuntimeSettings
    started_at: datetime


def get_services(request: Request) -> AppServices:
    return request.app.state.services
