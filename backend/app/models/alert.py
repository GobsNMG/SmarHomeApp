from typing import Literal
from pydantic import BaseModel

AlertCategory = Literal["CRITICAL", "WARNING", "MOTION", "SYSTEM"]
AlertSeverity = Literal["critical", "warning", "info"]


class AlertRecord(BaseModel):
    """Full alert model returned by REST and WebSocket endpoints."""

    id: str
    type: str
    category: AlertCategory
    severity: AlertSeverity
    title: str
    description: str
    timestamp: str
    source_sensor: str
    is_read: bool = False
    is_resolved: bool = False
    resolved_at: str | None = None
    source_mode: Literal["mock", "hardware"] = "mock"


class AlertsListResponse(BaseModel):
    """Response for GET /api/alerts."""

    alerts: list[AlertRecord]
    total: int
    unread_count: int
    unresolved_count: int
    active_critical_count: int


class AlertActionResponse(BaseModel):
    """Response after marking an alert read or resolved."""

    success: bool
    alert: AlertRecord
