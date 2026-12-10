from fastapi import APIRouter, Depends

from app.models.system import CameraStatusResponse
from app.state import AppServices, get_services

router = APIRouter(prefix="/api/camera", tags=["camera"])


@router.get("/status", response_model=CameraStatusResponse)
async def get_camera_status(
    services: AppServices = Depends(get_services),
) -> CameraStatusResponse:
    return await services.camera_service.get_status()


@router.post("/check", response_model=CameraStatusResponse)
async def refresh_camera_status(
    services: AppServices = Depends(get_services),
) -> CameraStatusResponse:
    return await services.camera_service.refresh_status()
