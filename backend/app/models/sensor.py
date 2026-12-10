from typing import Literal
from pydantic import BaseModel, Field

SensorName = Literal["temperature", "humidity", "gas", "motion"]
SensorStatus = Literal["normal", "warning", "critical", "offline"]
OperationMode = Literal["mock", "hardware"]
TimeRange = Literal["1h", "24h", "7d", "30d"]


class SensorReading(BaseModel):
    """Normalized incoming or persisted reading from any Smart Home sensor."""

    sensor: SensorName
    value: float | bool | None = None
    raw_value: float | None = None
    detected: bool | None = None
    unit: str
    status: SensorStatus = "normal"
    timestamp: str
    source_mode: OperationMode = "mock"


class SensorSnapshot(BaseModel):
    """Current live state of a single sensor for dashboard and detail endpoints."""

    sensor: SensorName
    online: bool
    status: SensorStatus
    value: float | bool | None = None
    raw_value: float | None = None
    detected: bool | None = None
    unit: str
    last_updated: str | None = None
    min_value: float | None = None
    max_value: float | None = None
    avg_value: float | None = None
    source_mode: OperationMode = "mock"


class SensorUpdateMessage(BaseModel):
    """Documented WebSocket message format for real-time sensor updates."""

    type: Literal["sensor_update"] = "sensor_update"
    sensor: SensorName
    value: float | bool | None = None
    raw_value: float | None = None
    detected: bool | None = None
    unit: str
    status: SensorStatus = "normal"
    online: bool = True
    timestamp: str


class SensorsCollectionResponse(BaseModel):
    """Response for GET /api/sensors."""

    mode: OperationMode
    arduino_connected: bool
    sensors: dict[SensorName, SensorSnapshot]
    timestamp: str


class HistoryPoint(BaseModel):
    """Single historical data point for charts or event timelines."""

    timestamp: str
    value: float | None = None
    raw_value: float | None = None
    detected: bool | None = None
    status: SensorStatus = "normal"


class SensorDetailResponse(BaseModel):
    """Response for GET /api/sensors/{sensor}."""

    snapshot: SensorSnapshot
    stats: dict[str, float | int | None] = Field(default_factory=dict)
    recent_history: list[HistoryPoint] = Field(default_factory=list)
    motion_events: list[HistoryPoint] = Field(default_factory=list)


class SystemEventRecord(BaseModel):
    """Persisted system connection / lifecycle event."""

    id: str
    event_type: str
    source: str
    status: str
    message: str
    source_mode: OperationMode
    timestamp: str


class HistoryResponse(BaseModel):
    """Response for GET /api/history."""

    range: TimeRange
    mode: OperationMode
    temperature: list[HistoryPoint] = Field(default_factory=list)
    humidity: list[HistoryPoint] = Field(default_factory=list)
    gas: list[HistoryPoint] = Field(default_factory=list)
    motion_events: list[HistoryPoint] = Field(default_factory=list)
    system_events: list[SystemEventRecord] = Field(default_factory=list)
    alerts: list[dict] = Field(default_factory=list)
