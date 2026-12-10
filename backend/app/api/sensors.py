from fastapi import APIRouter, Depends, Query

from app.models.sensor import (
    HistoryResponse,
    SensorDetailResponse,
    SensorName,
    SensorsCollectionResponse,
    TimeRange,
)
from app.state import AppServices, get_services

router = APIRouter(prefix="/api", tags=["sensors"])


@router.get("/sensors", response_model=SensorsCollectionResponse)
async def get_all_sensors(services: AppServices = Depends(get_services)) -> SensorsCollectionResponse:
    return services.sensor_service.get_all_snapshots(
        arduino_connected=services.arduino_service.arduino_connected
    )


@router.get("/sensors/temperature", response_model=SensorDetailResponse)
async def get_temperature_sensor(
    services: AppServices = Depends(get_services),
) -> SensorDetailResponse:
    return await services.sensor_service.get_sensor_detail("temperature")


@router.get("/sensors/humidity", response_model=SensorDetailResponse)
async def get_humidity_sensor(
    services: AppServices = Depends(get_services),
) -> SensorDetailResponse:
    return await services.sensor_service.get_sensor_detail("humidity")


@router.get("/sensors/gas", response_model=SensorDetailResponse)
async def get_gas_sensor(
    services: AppServices = Depends(get_services),
) -> SensorDetailResponse:
    return await services.sensor_service.get_sensor_detail("gas")


@router.get("/sensors/motion", response_model=SensorDetailResponse)
async def get_motion_sensor(
    services: AppServices = Depends(get_services),
) -> SensorDetailResponse:
    return await services.sensor_service.get_sensor_detail("motion")


@router.get("/history", response_model=HistoryResponse)
async def get_history(
    range: TimeRange = Query(default="24h"),
    sensor: SensorName | None = Query(default=None),
    services: AppServices = Depends(get_services),
) -> HistoryResponse:
    return await services.sensor_service.get_history(time_range=range, sensor=sensor)
