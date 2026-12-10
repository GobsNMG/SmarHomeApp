from typing import Literal
from pydantic import BaseModel, Field
from app.models.sensor import OperationMode

OverallHomeStatus = Literal["normal", "warning", "critical", "offline"]
CameraConnectionStatus = Literal["not_connected", "connecting", "online", "error"]


class ThresholdConfig(BaseModel):
    """Configurable sensor warning and critical thresholds."""

    temp_min: float = 15.0
    temp_max: float = 30.0
    humidity_min: float = 25.0
    humidity_max: float = 70.0
    gas_raw_threshold: float = 400.0


class NotificationPreferences(BaseModel):
    """Backend notification & alert cooldown configuration."""

    enabled: bool = True
    critical_enabled: bool = True
    warning_enabled: bool = True
    motion_enabled: bool = True
    system_enabled: bool = True
    cooldown_seconds: int = Field(default=60, ge=5, le=3600)


class HardwareConfig(BaseModel):
    """Configurable hardware abstraction parameters."""

    transport: Literal["serial", "mqtt"] = "serial"
    protocol: Literal["json", "kv"] = "json"
    serial_port: str = "/dev/ttyUSB0"
    serial_baudrate: int = 9600
    mqtt_broker_host: str = "localhost"
    mqtt_broker_port: int = 1883
    mqtt_topic_prefix: str = "smarthome/sensors"
    heartbeat_timeout_seconds: int = Field(default=15, ge=5, le=300)


class CameraConfig(BaseModel):
    """Decoupled camera stream configuration."""

    stream_url: str | None = None
    snapshot_url: str | None = None
    protocol: str = "unconfigured"


class RuntimeSettings(BaseModel):
    """Full mutable runtime configuration returned by GET/PUT /api/settings."""

    operation_mode: OperationMode = "mock"
    thresholds: ThresholdConfig = Field(default_factory=ThresholdConfig)
    notifications: NotificationPreferences = Field(default_factory=NotificationPreferences)
    hardware: HardwareConfig = Field(default_factory=HardwareConfig)
    camera: CameraConfig = Field(default_factory=CameraConfig)


class RuntimeSettingsUpdate(BaseModel):
    """Partial update payload for PUT /api/settings."""

    operation_mode: OperationMode | None = None
    thresholds: ThresholdConfig | None = None
    notifications: NotificationPreferences | None = None
    hardware: HardwareConfig | None = None
    camera: CameraConfig | None = None


class SystemStatusResponse(BaseModel):
    """Response for GET /api/system/status."""

    overall_status: OverallHomeStatus
    raspberry_pi_online: bool = True
    arduino_connected: bool
    mode: OperationMode
    transport: str
    protocol: str
    last_arduino_message: str | None = None
    active_alerts_count: int
    critical_alerts_count: int
    unread_alerts_count: int
    uptime_seconds: int
    websocket_clients: int
    timestamp: str


class CameraStatusResponse(BaseModel):
    """Response for GET /api/camera/status (strictly separate from sensors)."""

    configured: bool
    status: CameraConnectionStatus
    protocol: str
    stream_url: str | None = None
    snapshot_url: str | None = None
    last_updated: str | None = None
    message: str


class PushTokenRequest(BaseModel):
    """Expo push token registration payload."""

    token: str
    platform: str = "android"


class MockTriggerRequest(BaseModel):
    """Supported on-demand mock scenario trigger actions."""

    scenario: Literal[
        "gas_spike",
        "motion",
        "temp_high",
        "temp_low",
        "humidity_high",
        "arduino_disconnect",
        "arduino_reconnect",
        "reset_normal",
    ]
