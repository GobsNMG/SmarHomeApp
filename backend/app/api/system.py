from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from app.config import settings
from app.database.database import utc_now_iso
from app.models.system import (
    MockTriggerRequest,
    OverallHomeStatus,
    PushTokenRequest,
    RuntimeSettings,
    RuntimeSettingsUpdate,
    SystemStatusResponse,
)
from app.state import AppServices, get_services

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
async def health_check(services: AppServices = Depends(get_services)) -> dict:
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "mode": services.runtime_settings.operation_mode,
        "timestamp": utc_now_iso(),
    }


@router.get("/system/status", response_model=SystemStatusResponse)
async def get_system_status(
    services: AppServices = Depends(get_services),
) -> SystemStatusResponse:
    mode = services.runtime_settings.operation_mode
    counts = await services.db.get_alert_counts(mode)
    snapshots = services.sensor_service.get_all_snapshots(
        services.arduino_service.arduino_connected
    ).sensors

    overall: OverallHomeStatus = "normal"
    if not services.arduino_service.arduino_connected:
        overall = "offline"
    elif counts["active_critical_count"] > 0 or any(
        s.status == "critical" for s in snapshots.values()
    ):
        overall = "critical"
    elif counts["unresolved_count"] > 0 or any(
        s.status == "warning" for s in snapshots.values()
    ):
        overall = "warning"

    uptime = int((datetime.now(timezone.utc) - services.started_at).total_seconds())
    return SystemStatusResponse(
        overall_status=overall,
        raspberry_pi_online=True,
        arduino_connected=services.arduino_service.arduino_connected,
        mode=mode,
        transport=services.runtime_settings.hardware.transport,
        protocol=services.runtime_settings.hardware.protocol,
        last_arduino_message=services.arduino_service.last_message_iso,
        active_alerts_count=counts["unresolved_count"],
        critical_alerts_count=counts["active_critical_count"],
        unread_alerts_count=counts["unread_count"],
        uptime_seconds=uptime,
        websocket_clients=services.ws_manager.client_count,
        timestamp=utc_now_iso(),
    )


@router.get("/settings", response_model=RuntimeSettings)
async def get_runtime_settings(
    services: AppServices = Depends(get_services),
) -> RuntimeSettings:
    return services.runtime_settings


@router.put("/settings", response_model=RuntimeSettings)
async def update_runtime_settings(
    payload: RuntimeSettingsUpdate,
    services: AppServices = Depends(get_services),
) -> RuntimeSettings:
    current = services.runtime_settings
    updated = RuntimeSettings(
        operation_mode=payload.operation_mode or current.operation_mode,
        thresholds=payload.thresholds or current.thresholds,
        notifications=payload.notifications or current.notifications,
        hardware=payload.hardware or current.hardware,
        camera=payload.camera or current.camera,
    )

    if updated.thresholds.temp_min >= updated.thresholds.temp_max:
        raise HTTPException(
            status_code=400, detail="Minimum temperature threshold must be below maximum."
        )
    if updated.thresholds.humidity_min >= updated.thresholds.humidity_max:
        raise HTTPException(
            status_code=400, detail="Minimum humidity threshold must be below maximum."
        )

    services.runtime_settings = updated
    await services.db.set_setting("runtime_settings", updated.model_dump())

    if updated.operation_mode == "mock":
        await services.db.seed_mock_history_if_empty()

    await services.arduino_service.reconfigure(
        mode=updated.operation_mode,
        hardware_config=updated.hardware,
        thresholds=updated.thresholds,
        notifications=updated.notifications,
    )
    await services.camera_service.update_config(updated.camera)
    return updated


@router.post("/notifications/register")
async def register_push_token(
    payload: PushTokenRequest,
    services: AppServices = Depends(get_services),
) -> dict[str, bool]:
    await services.notification_service.register_token(payload.token, payload.platform)
    return {"success": True}


@router.post("/system/mock/trigger")
async def trigger_mock_event(
    payload: MockTriggerRequest,
    services: AppServices = Depends(get_services),
) -> dict[str, str | bool]:
    if services.runtime_settings.operation_mode != "mock":
        raise HTTPException(
            status_code=400,
            detail="Mock event triggers are disabled in REAL HARDWARE MODE.",
        )
    services.arduino_service.trigger_mock(payload.scenario)
    return {"success": True, "scenario": payload.scenario}
