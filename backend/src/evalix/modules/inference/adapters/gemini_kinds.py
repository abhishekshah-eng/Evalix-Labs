"""Image and speech output (generateContent) and embeddings (embedContent) on Gemini.

Fields are from the Gemini API reference (ai.google.dev/api/generate-content: responseModalities,
imageConfig, speechConfig) and the embeddings guide (embedContent, batchEmbedContents).
"""

from __future__ import annotations

import base64
from typing import Any

from evalix.modules.inference.types import ErrorCode, InferenceError, KindRequest, KindResponse

_ACCEPTS = {
    "image": {"aspect_ratio", "image_size", "seed"},
    "speech": {"voice"},
    "embedding": {"dimensions", "task_type"},
}


def _check(req: KindRequest) -> dict[str, Any]:
    if req.kind not in _ACCEPTS:
        raise InferenceError(ErrorCode.CONFIG_ERROR, f"Gemini can't call {req.kind} models here yet")
    s = {k: v for k, v in req.settings.items() if v is not None}
    if bad := sorted(s.keys() - _ACCEPTS[req.kind]):
        raise InferenceError(ErrorCode.CONFIG_ERROR, f"{req.kind}.{bad[0]} isn't a Gemini setting")
    return s


def generate_payload(req: KindRequest) -> dict[str, Any]:
    """generateContent body for image or speech output (no maxOutputTokens: image models reject it)."""
    s = _check(req)
    gen: dict[str, Any]
    if req.kind == "image":
        gen = {"responseModalities": ["TEXT", "IMAGE"]}
        image = {"aspectRatio": s.get("aspect_ratio"), "imageSize": s.get("image_size")}
        if image := {k: v for k, v in image.items() if v}:
            gen["imageConfig"] = image
        if "seed" in s:
            gen["seed"] = s["seed"]
    elif req.kind == "speech":
        voice = {"prebuiltVoiceConfig": {"voiceName": s["voice"]}}
        gen = {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": voice}}
    else:
        raise InferenceError(ErrorCode.CONFIG_ERROR, f"{req.kind} doesn't use generateContent")
    return {"contents": [{"role": "user", "parts": [{"text": req.text or ""}]}], "generationConfig": gen}


def parse_generated(req: KindRequest, body: dict[str, Any], latency_ms: int) -> KindResponse:
    parts = ((body.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
    media = [
        (
            base64.b64decode(p["inlineData"]["data"]),
            p["inlineData"].get("mimeType", "application/octet-stream"),
        )
        for p in parts
        if p.get("inlineData", {}).get("data")
    ]
    if not media:
        raise InferenceError(ErrorCode.EMPTY_RESPONSE, f"No {req.kind} returned", raw=body)
    text = "".join(p.get("text", "") for p in parts if not p.get("thought")) or None
    return KindResponse(
        req.kind, text=text, media=media, latency_ms=latency_ms, model_version=body.get("modelVersion")
    )


def embed_payload(model: str, req: KindRequest) -> tuple[str, dict[str, Any]]:
    """(method, body): embedContent for one input, batchEmbedContents for several."""
    s = _check(req)
    extra = {"taskType": s.get("task_type"), "outputDimensionality": s.get("dimensions")}
    extra = {k: v for k, v in extra.items() if v}
    one = [{"model": f"models/{model}", "content": {"parts": [{"text": t}]}, **extra} for t in req.texts]
    if len(one) == 1:
        return "embedContent", one[0]
    return "batchEmbedContents", {"requests": one}


def parse_embeddings(req: KindRequest, body: dict[str, Any], latency_ms: int) -> KindResponse:
    rows = body.get("embeddings") or ([body["embedding"]] if "embedding" in body else [])
    return KindResponse(req.kind, vectors=[list(r.get("values") or []) for r in rows], latency_ms=latency_ms)
