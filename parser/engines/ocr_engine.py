from __future__ import annotations

import base64
import io
import json
import os
from dataclasses import dataclass
from typing import Any, Optional

import httpx
import numpy as np
from PIL import Image


@dataclass
class OcrSpan:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    score: float

    @property
    def y_center(self) -> float:
        return (self.y0 + self.y1) / 2.0

    @property
    def x_center(self) -> float:
        return (self.x0 + self.x1) / 2.0

    @property
    def height(self) -> float:
        return max(1.0, self.y1 - self.y0)


class RapidOcrEngine:
    """Singleton preguiçoso do RapidOCR (ONNX Runtime local, 100% offline)."""

    _instance: Any = None
    _api_style: str = "v2"

    @classmethod
    def _get_engine(cls) -> Any:
        if cls._instance is None:
            try:
                from rapidocr import RapidOCR

                cls._instance = RapidOCR()
                cls._api_style = "v2"
            except ImportError:
                from rapidocr_onnxruntime import RapidOCR

                cls._instance = RapidOCR()
                cls._api_style = "v1"
        return cls._instance

    @classmethod
    def extract_spans(cls, image: Image.Image) -> list[OcrSpan]:
        engine = cls._get_engine()
        arr = np.array(image.convert("RGB"))
        raw = engine(arr)
        spans: list[OcrSpan] = []

        if cls._api_style == "v2" and hasattr(raw, "boxes") and hasattr(raw, "txts"):
            boxes = raw.boxes
            txts = raw.txts
            scores = raw.scores
            if boxes is None or txts is None:
                return []
            for box, text, score in zip(boxes, txts, scores):
                xs = [float(pt[0]) for pt in box]
                ys = [float(pt[1]) for pt in box]
                clean = str(text).strip()
                if not clean:
                    continue
                spans.append(
                    OcrSpan(
                        x0=min(xs),
                        y0=min(ys),
                        x1=max(xs),
                        y1=max(ys),
                        text=clean,
                        score=float(score),
                    )
                )
            return spans

        result = raw[0] if isinstance(raw, tuple) else raw
        if not result:
            return []
        for entry in result:
            box, text, score = entry
            xs = [float(pt[0]) for pt in box]
            ys = [float(pt[1]) for pt in box]
            clean = str(text).strip()
            if not clean:
                continue
            spans.append(
                OcrSpan(
                    x0=min(xs),
                    y0=min(ys),
                    x1=max(xs),
                    y1=max(ys),
                    text=clean,
                    score=float(score),
                )
            )
        return spans


def cluster_spans_into_lines(
    spans: list[OcrSpan], y_tolerance: Optional[float] = None
) -> list[list[OcrSpan]]:
    """Agrupa tokens OCR em linhas lógicas ordenadas de cima para baixo e esquerda para direita."""
    if not spans:
        return []

    sorted_spans = sorted(spans, key=lambda s: (s.y_center, s.x0))
    median_h = float(np.median([s.height for s in sorted_spans]))
    tol = y_tolerance if y_tolerance is not None else max(8.0, median_h * 0.55)

    lines: list[list[OcrSpan]] = []
    line_ys: list[float] = []

    for sp in sorted_spans:
        if not lines or abs(sp.y_center - line_ys[-1]) > tol:
            lines.append([sp])
            line_ys.append(sp.y_center)
        else:
            lines[-1].append(sp)
            # Atualiza centroide médio da linha
            line_ys[-1] = sum(item.y_center for item in lines[-1]) / len(lines[-1])

    for line in lines:
        line.sort(key=lambda s: s.x0)

    return lines


class GeminiVisionEngine:
    """Fallback opcional via Gemini Vision API (ativado apenas se GEMINI_API_KEY estiver definida)."""

    @staticmethod
    def is_available() -> bool:
        return bool(os.environ.get("GEMINI_API_KEY", "").strip())

    @staticmethod
    def extract_structured_json(
        images: list[Image.Image], prompt: str, timeout_s: float = 60.0
    ) -> Optional[dict[str, Any]]:
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not api_key:
            return None

        model = (
            os.environ.get("GEMINI_MODEL", "").strip()
            or os.environ.get("GEMINI_VISION_MODEL", "").strip()
            or "gemini-3.5-flash-lite"
        )
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"

        parts: list[dict[str, Any]] = [{"text": prompt}]
        for img in images:
            buf = io.BytesIO()
            img.convert("RGB").save(buf, format="JPEG", quality=90)
            b64 = base64.b64encode(buf.getvalue()).decode("ascii")
            parts.append({"inline_data": {"mime_type": "image/jpeg", "data": b64}})

        payload = {
            "contents": [{"parts": parts}],
            "generationConfig": {
                "temperature": 0.0,
                "responseMimeType": "application/json",
            },
        }

        with httpx.Client(timeout=timeout_s) as client:
            resp = client.post(url, json=payload)
            resp.raise_for_status()
            data = resp.json()

        candidates = data.get("candidates") or []
        if not candidates:
            return None
        text_out = candidates[0]["content"]["parts"][0]["text"]
        return json.loads(text_out)
