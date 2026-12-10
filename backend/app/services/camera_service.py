from abc import ABC, abstractmethod
import httpx

from app.database.database import utc_now_iso
from app.models.system import CameraConfig, CameraStatusResponse
from app.websocket.manager import WebSocketManager


class CameraProvider(ABC):
    """Abstract camera provider decoupled from sensor monitoring."""

    @abstractmethod
    async def get_status(self) -> CameraStatusResponse:
        raise NotImplementedError


class UnconfiguredCameraProvider(CameraProvider):
    """Default provider when no camera stream is connected or configured."""

    async def get_status(self) -> CameraStatusResponse:
        return CameraStatusResponse(
            configured=False,
            status="not_connected",
            protocol="unconfigured",
            stream_url=None,
            snapshot_url=None,
            last_updated=None,
            message="Camera is not connected. Configure a Raspberry Pi camera stream URL in Settings when hardware is attached.",
        )


class ConfiguredStreamCameraProvider(CameraProvider):
    """Provider for a configured Raspberry Pi camera stream (MJPEG / HTTP snapshot / RTSP proxy)."""

    def __init__(self, config: CameraConfig) -> None:
        self.config = config
        self._last_updated: str | None = None

    async def get_status(self) -> CameraStatusResponse:
        target_url = self.config.snapshot_url or self.config.stream_url
        if not target_url:
            return await UnconfiguredCameraProvider().get_status()

        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                resp = await client.head(target_url)
                if resp.status_code < 400:
                    self._last_updated = utc_now_iso()
                    return CameraStatusResponse(
                        configured=True,
                        status="online",
                        protocol=self.config.protocol or "http",
                        stream_url=self.config.stream_url,
                        snapshot_url=self.config.snapshot_url,
                        last_updated=self._last_updated,
                        message="Camera stream is reachable.",
                    )
                return CameraStatusResponse(
                    configured=True,
                    status="error",
                    protocol=self.config.protocol or "http",
                    stream_url=self.config.stream_url,
                    snapshot_url=self.config.snapshot_url,
                    last_updated=self._last_updated,
                    message=f"Camera endpoint returned HTTP {resp.status_code}.",
                )
        except Exception as exc:
            return CameraStatusResponse(
                configured=True,
                status="error",
                protocol=self.config.protocol or "http",
                stream_url=self.config.stream_url,
                snapshot_url=self.config.snapshot_url,
                last_updated=self._last_updated,
                message=f"Camera stream unreachable: {exc}",
            )


class CameraService:
    """Manages camera configuration and status independently of Arduino sensors."""

    def __init__(self, ws_manager: WebSocketManager, initial_config: CameraConfig) -> None:
        self.ws_manager = ws_manager
        self._config = initial_config
        self._provider: CameraProvider = self._build_provider(initial_config)
        self._cached_status: CameraStatusResponse | None = None

    @staticmethod
    def _build_provider(config: CameraConfig) -> CameraProvider:
        if config.stream_url or config.snapshot_url:
            return ConfiguredStreamCameraProvider(config)
        return UnconfiguredCameraProvider()

    async def update_config(self, config: CameraConfig) -> CameraStatusResponse:
        self._config = config
        self._provider = self._build_provider(config)
        return await self.refresh_status()

    async def get_status(self) -> CameraStatusResponse:
        if self._cached_status is None:
            self._cached_status = await self._provider.get_status()
        return self._cached_status

    async def refresh_status(self) -> CameraStatusResponse:
        status = await self._provider.get_status()
        self._cached_status = status
        await self.ws_manager.broadcast(
            {"type": "camera_status", "camera": status.model_dump()}
        )
        return status
