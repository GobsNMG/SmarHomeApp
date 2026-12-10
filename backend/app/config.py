from typing import Literal
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Smart Home IoT Server"
    APP_VERSION: str = "1.0.0"
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    DATABASE_PATH: str = "./smarthome.db"

    # Strict mode isolation: "mock" vs "hardware"
    OPERATION_MODE: Literal["mock", "hardware"] = "mock"

    # Hardware abstraction settings (used when OPERATION_MODE == "hardware")
    HARDWARE_TRANSPORT: Literal["serial", "mqtt"] = "serial"
    HARDWARE_PROTOCOL: Literal["json", "kv"] = "json"
    SERIAL_PORT: str = "/dev/ttyUSB0"
    SERIAL_BAUDRATE: int = 9600
    MQTT_BROKER_HOST: str = "localhost"
    MQTT_BROKER_PORT: int = 1883
    MQTT_TOPIC_PREFIX: str = "smarthome/sensors"

    # Watchdog and alerts
    HEARTBEAT_TIMEOUT_SECONDS: int = 15
    ALERT_COOLDOWN_SECONDS: int = 60

    # Default sensor thresholds
    TEMP_MIN_THRESHOLD: float = 15.0
    TEMP_MAX_THRESHOLD: float = 30.0
    HUMIDITY_MIN_THRESHOLD: float = 25.0
    HUMIDITY_MAX_THRESHOLD: float = 70.0
    GAS_RAW_THRESHOLD: float = 400.0

    # Camera configuration (decoupled from sensor monitoring)
    CAMERA_STREAM_URL: str | None = None
    CAMERA_SNAPSHOT_URL: str | None = None
    CAMERA_PROTOCOL: str = "unconfigured"


settings = Settings()
