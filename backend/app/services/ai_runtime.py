"""Thread-safe CPU inference runtimes for rembg (ONNX Runtime) and Real-ESRGAN v3 (Spandrel + PyTorch CPU)."""

from __future__ import annotations

from contextlib import contextmanager
import gc
import logging
import os
import threading
import time
from typing import Iterator, Literal, Protocol

import cv2
import numpy as np
from PIL import Image

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.services.ai_model_manager import AIModelManager

logger = logging.getLogger(__name__)


class BackgroundRemovalEngineProtocol(Protocol):
    """Protocol for background removal inference backends (real rembg or test doubles)."""

    def remove_background(self, image: Image.Image) -> Image.Image:
        """Return an RGBA Pillow Image with background removed, matching source dimensions."""
        ...


class UpscaleEngineProtocol(Protocol):
    """Protocol for super-resolution inference backends (real Real-ESRGAN or test doubles)."""

    def upscale(self, image: Image.Image, *, scale: Literal[2, 4]) -> Image.Image:
        """Return an upscaled RGB/RGBA Pillow Image at exact (W*scale, H*scale) preserving alpha."""
        ...


class AIConcurrencyLimiter:
    """Bounded concurrency gate protecting CPU/RAM (15 GiB, no swap) from parallel heavy inference."""

    def __init__(self, *, max_concurrency: int = 1, wait_timeout_seconds: float = 60.0) -> None:
        self._semaphore = threading.BoundedSemaphore(value=max_concurrency)
        self._wait_timeout_seconds = wait_timeout_seconds

    @contextmanager
    def acquire(self) -> Iterator[None]:
        acquired = self._semaphore.acquire(timeout=self._wait_timeout_seconds)
        if not acquired:
            raise AppError(
                status_code=503,
                code="AI_SERVICE_BUSY",
                message="AI processing worker is busy with another request. Please retry shortly.",
            )
        try:
            yield
        finally:
            self._semaphore.release()


def _bleed_rgb_into_transparent_edges(rgb: np.ndarray, alpha: np.ndarray, radius: int = 4) -> np.ndarray:
    """Propagate nearby foreground RGB colors into fully transparent pixels (alpha == 0).

    Prevents dark/white edge fringing when running neural super-resolution on transparent PNGs.
    """
    transparent_mask = alpha == 0
    if not np.any(transparent_mask) or np.all(transparent_mask):
        return rgb

    filled = rgb.copy()
    opaque_mask = (~transparent_mask).astype(np.uint8)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))

    for _ in range(radius):
        dilated_mask = cv2.dilate(opaque_mask, kernel)
        frontier = (dilated_mask > 0) & (opaque_mask == 0)
        if not np.any(frontier):
            break
        # Dilate each channel over current valid region to carry foreground hues outward cleanly.
        dilated_rgb = cv2.dilate(filled, kernel)
        filled[frontier] = dilated_rgb[frontier]
        opaque_mask = dilated_mask

    return filled


class RembgBackgroundRemovalEngine:
    """CPU-only rembg inference engine backed by verified u2net ONNX weights and reusable sessions."""

    def __init__(
        self,
        *,
        model_manager: AIModelManager,
        model_name: str = "u2net",
        cpu_threads: int = 4,
    ) -> None:
        self._model_manager = model_manager
        self._model_name = model_name
        self._cpu_threads = cpu_threads
        self._session_lock = threading.Lock()
        self._session = None

    def _get_or_create_session(self):
        # Always verify model integrity before creating or reusing a session.
        self._model_manager.verify_model_ready(self._model_name)

        with self._session_lock:
            if self._session is not None:
                return self._session

            t0 = time.perf_counter()
            u2net_home = self._model_manager.get_u2net_home()
            os.environ["U2NET_HOME"] = str(u2net_home)
            try:
                import onnxruntime as ort
                from rembg import new_session

                sess_opts = ort.SessionOptions()
                sess_opts.intra_op_num_threads = self._cpu_threads
                sess_opts.inter_op_num_threads = 1
                sess_opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

                self._session = new_session(
                    self._model_name,
                    sess_opts=sess_opts,
                    providers=["CPUExecutionProvider"],
                )
            except AppError:
                raise
            except Exception as exc:
                logger.exception("Failed initializing rembg ONNX session (%s).", type(exc).__name__)
                raise AppError(
                    status_code=503,
                    code="AI_SERVICE_UNAVAILABLE",
                    message="AI background removal runtime could not be initialized.",
                ) from exc

            logger.info(
                "Initialized rembg session model=%s in %.2fs (CPUExecutionProvider, threads=%d).",
                self._model_name,
                time.perf_counter() - t0,
                self._cpu_threads,
            )
            return self._session

    def remove_background(self, image: Image.Image) -> Image.Image:
        session = self._get_or_create_session()
        t0 = time.perf_counter()
        try:
            from rembg import remove

            result = remove(image, session=session)
            if not isinstance(result, Image.Image):
                raise RuntimeError("rembg returned unexpected output type.")
            if result.mode != "RGBA":
                converted = result.convert("RGBA")
                result.close()
                result = converted
        except AppError:
            raise
        except MemoryError as exc:
            gc.collect()
            logger.error("Memory limit reached during background removal.")
            raise AppError(
                status_code=503,
                code="AI_SERVICE_UNAVAILABLE",
                message="Insufficient memory available to complete background removal.",
            ) from exc
        except Exception as exc:
            logger.exception("rembg background removal inference failed (%s).", type(exc).__name__)
            raise AppError(
                status_code=500,
                code="AI_PROCESSING_FAILED",
                message="Background removal processing failed.",
            ) from exc

        logger.info(
            "rembg inference complete (%dx%d -> %dx%d) in %.2fs.",
            image.width,
            image.height,
            result.width,
            result.height,
            time.perf_counter() - t0,
        )
        return result


class RealEsrganUpscaleEngine:
    """CPU-only Real-ESRGAN super-resolution using official realesr-general-x4v3 weights via Spandrel.

    Uses strict `torch.load(..., weights_only=True)`, tiled inference for bounded memory, and
    fringe-free alpha preservation. Supports 4x native super-resolution and 2x (4x neural
    super-resolution + anti-aliased LANCZOS4 downscale, matching official RealESRGANer outscale=2).
    """

    def __init__(
        self,
        *,
        model_manager: AIModelManager,
        model_name: str = "realesr-general-x4v3",
        cpu_threads: int = 4,
        tile_size: int = 256,
        tile_pad: int = 16,
    ) -> None:
        self._model_manager = model_manager
        self._model_name = model_name
        self._cpu_threads = cpu_threads
        self._tile_size = tile_size
        self._tile_pad = tile_pad
        self._model_lock = threading.Lock()
        self._model = None

    def _get_or_load_model(self):
        model_path = self._model_manager.verify_model_ready(self._model_name)

        with self._model_lock:
            if self._model is not None:
                return self._model

            t0 = time.perf_counter()
            try:
                import torch
                from spandrel import ImageModelDescriptor, ModelLoader

                torch.set_num_threads(self._cpu_threads)
                state_dict = torch.load(model_path, map_location="cpu", weights_only=True)
                descriptor = ModelLoader(device=torch.device("cpu")).load_from_state_dict(
                    state_dict
                )
                if not isinstance(descriptor, ImageModelDescriptor):
                    raise RuntimeError("Loaded model is not an image super-resolution architecture.")
                descriptor.eval()
                self._model = descriptor
            except AppError:
                raise
            except Exception as exc:
                logger.exception("Failed loading Real-ESRGAN weights (%s).", type(exc).__name__)
                raise AppError(
                    status_code=503,
                    code="AI_SERVICE_UNAVAILABLE",
                    message="AI image enhancement runtime could not be initialized.",
                ) from exc

            logger.info(
                "Loaded Real-ESRGAN model=%s arch=%s native_scale=%dx in %.2fs (CPU, threads=%d).",
                self._model_name,
                self._model.architecture.id,
                self._model.scale,
                time.perf_counter() - t0,
                self._cpu_threads,
            )
            return self._model

    def _run_tiled_rgb_inference(self, rgb_uint8: np.ndarray) -> np.ndarray:
        import torch

        descriptor = self._get_or_load_model()
        net_scale = int(descriptor.scale)
        h, w, _ = rgb_uint8.shape
        tile_size = self._tile_size
        tile_pad = self._tile_pad

        out_rgb = np.empty((h * net_scale, w * net_scale, 3), dtype=np.uint8)

        with torch.inference_mode():
            for y in range(0, h, tile_size):
                y_end = min(y + tile_size, h)
                y0 = max(y - tile_pad, 0)
                y1 = min(y_end + tile_pad, h)
                for x in range(0, w, tile_size):
                    x_end = min(x + tile_size, w)
                    x0 = max(x - tile_pad, 0)
                    x1 = min(x_end + tile_pad, w)

                    tile = np.ascontiguousarray(rgb_uint8[y0:y1, x0:x1], dtype=np.float32) / 255.0
                    tensor = torch.from_numpy(tile.transpose(2, 0, 1)).unsqueeze(0)
                    pred = descriptor(tensor).squeeze(0).clamp_(0.0, 1.0).numpy()
                    pred_u8 = np.clip(np.rint(pred.transpose(1, 2, 0) * 255.0), 0, 255).astype(
                        np.uint8
                    )

                    crop_top = (y - y0) * net_scale
                    crop_left = (x - x0) * net_scale
                    crop_bottom = crop_top + (y_end - y) * net_scale
                    crop_right = crop_left + (x_end - x) * net_scale

                    out_rgb[
                        y * net_scale : y_end * net_scale,
                        x * net_scale : x_end * net_scale,
                    ] = pred_u8[crop_top:crop_bottom, crop_left:crop_right]

        return out_rgb

    def upscale(self, image: Image.Image, *, scale: Literal[2, 4]) -> Image.Image:
        if scale not in (2, 4):
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Supported enhancement scales are 2 and 4.",
            )

        t0 = time.perf_counter()
        target_w = image.width * scale
        target_h = image.height * scale

        try:
            has_alpha = False
            if image.mode == "RGBA":
                rgba = np.asarray(image, dtype=np.uint8)
                alpha_ch = rgba[:, :, 3]
                has_alpha = bool(np.any(alpha_ch < 255))
                rgb_in = (
                    _bleed_rgb_into_transparent_edges(rgba[:, :, :3], alpha_ch, radius=4)
                    if has_alpha
                    else rgba[:, :, :3]
                )
            else:
                rgb_img = image.convert("RGB") if image.mode != "RGB" else image
                rgb_in = np.asarray(rgb_img, dtype=np.uint8)
                alpha_ch = None

            sr_rgb_4x = self._run_tiled_rgb_inference(rgb_in)

            if sr_rgb_4x.shape[1] != target_w or sr_rgb_4x.shape[0] != target_h:
                sr_rgb = cv2.resize(
                    sr_rgb_4x,
                    (target_w, target_h),
                    interpolation=cv2.INTER_LANCZOS4,
                )
            else:
                sr_rgb = sr_rgb_4x

            if has_alpha and alpha_ch is not None:
                sr_alpha = cv2.resize(
                    alpha_ch,
                    (target_w, target_h),
                    interpolation=cv2.INTER_CUBIC,
                )
                sr_alpha = np.clip(sr_alpha, 0, 255).astype(np.uint8)
                merged = np.dstack((sr_rgb, sr_alpha))
                result = Image.fromarray(merged, mode="RGBA")
            else:
                result = Image.fromarray(sr_rgb, mode="RGB")
        except AppError:
            raise
        except MemoryError as exc:
            gc.collect()
            logger.error("Memory limit reached during Real-ESRGAN upscaling.")
            raise AppError(
                status_code=503,
                code="AI_SERVICE_UNAVAILABLE",
                message="Insufficient memory available to complete image enhancement.",
            ) from exc
        except Exception as exc:
            logger.exception("Real-ESRGAN upscaling inference failed (%s).", type(exc).__name__)
            raise AppError(
                status_code=500,
                code="AI_PROCESSING_FAILED",
                message="Image enhancement processing failed.",
            ) from exc

        logger.info(
            "Real-ESRGAN %dx upscale complete (%dx%d -> %dx%d, alpha=%s) in %.2fs.",
            scale,
            image.width,
            image.height,
            result.width,
            result.height,
            has_alpha,
            time.perf_counter() - t0,
        )
        return result


class AIRuntimeRegistry:
    """Process-wide reusable AI runtime container (one concurrency gate + reusable model sessions)."""

    def __init__(self, settings: Settings) -> None:
        self.model_manager = AIModelManager.from_settings(settings)
        self.concurrency_limiter = AIConcurrencyLimiter(
            max_concurrency=settings.ai_max_concurrency,
            wait_timeout_seconds=settings.ai_concurrency_wait_timeout_seconds,
        )
        self.bg_engine = RembgBackgroundRemovalEngine(
            model_manager=self.model_manager,
            model_name=settings.ai_bg_model_name,
            cpu_threads=settings.ai_cpu_threads,
        )
        self.upscale_engine = RealEsrganUpscaleEngine(
            model_manager=self.model_manager,
            model_name=settings.ai_upscale_model_name,
            cpu_threads=settings.ai_cpu_threads,
            tile_size=settings.ai_upscale_tile_size,
            tile_pad=settings.ai_upscale_tile_pad,
        )


_registry_lock = threading.Lock()
_default_registry: AIRuntimeRegistry | None = None


def get_ai_runtime_registry() -> AIRuntimeRegistry:
    """Return process-wide reusable AI engines and bounded concurrency limiter."""
    global _default_registry
    with _registry_lock:
        if _default_registry is None:
            _default_registry = AIRuntimeRegistry(get_settings())
        return _default_registry


def reset_ai_runtime_registry() -> None:
    """Reset cached runtime registry (useful when settings change in isolated tests)."""
    global _default_registry
    with _registry_lock:
        _default_registry = None
