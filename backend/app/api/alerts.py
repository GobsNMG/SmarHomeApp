from fastapi import APIRouter, Depends, HTTPException, Query

from app.models.alert import AlertActionResponse, AlertsListResponse
from app.state import AppServices, get_services

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


@router.get("", response_model=AlertsListResponse)
async def list_alerts(
    severity: str | None = Query(default=None),
    category: str | None = Query(default=None),
    sensor: str | None = Query(default=None),
    resolved: bool | None = Query(default=None),
    unread_only: bool = Query(default=False),
    limit: int = Query(default=100, ge=1, le=500),
    services: AppServices = Depends(get_services),
) -> AlertsListResponse:
    return await services.alert_service.list_alerts(
        source_mode=services.runtime_settings.operation_mode,
        severity=severity,
        category=category,
        sensor=sensor,
        resolved=resolved,
        unread_only=unread_only,
        limit=limit,
    )


@router.post("/read-all")
async def mark_all_read(services: AppServices = Depends(get_services)) -> dict[str, int | bool]:
    updated = await services.alert_service.mark_all_read(
        services.runtime_settings.operation_mode
    )
    return {"success": True, "updated": updated}


@router.post("/{alert_id}/read", response_model=AlertActionResponse)
async def mark_alert_read(
    alert_id: str,
    services: AppServices = Depends(get_services),
) -> AlertActionResponse:
    alert = await services.alert_service.mark_read(alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail="Alert not found.")
    return AlertActionResponse(success=True, alert=alert)


@router.post("/{alert_id}/resolve", response_model=AlertActionResponse)
async def mark_alert_resolved(
    alert_id: str,
    services: AppServices = Depends(get_services),
) -> AlertActionResponse:
    alert = await services.alert_service.mark_resolved(alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail="Alert not found.")
    return AlertActionResponse(success=True, alert=alert)
