"""Speech, image, embedding and rerank calls on OpenAI-style APIs.

Request fields follow openai-python's *_create_params types (audio/transcriptions, audio/speech,
images/generations, embeddings) and Cohere's /v2/rerank, which vLLM serves as /v1/rerank.
"""

from __future__ import annotations

import base64
import struct
from typing import TYPE_CHECKING, Any

from evalix.modules.inference.types import ErrorCode, InferenceError, KindRequest, KindResponse

if TYPE_CHECKING:
    from evalix.modules.inference.adapters.openai_compatible import OpenAICompatibleAdapter

AUDIO_MIME = {
    "mp3": "audio/mpeg",
    "opus": "audio/ogg",
    "aac": "audio/aac",
    "flac": "audio/flac",
    "wav": "audio/wav",
    "pcm": "audio/pcm",
}
_GEMINI_ONLY = {"image": ("aspect_ratio", "image_size"), "embedding": ("task_type",)}


def _set(settings: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in settings.items() if v is not None}


def _refuse_foreign(req: KindRequest, s: dict[str, Any]) -> None:
    if bad := [k for k in _GEMINI_ONLY.get(req.kind, ()) if k in s]:
        raise InferenceError(
            ErrorCode.CONFIG_ERROR, f"{req.kind}.{bad[0]} is a Gemini setting; this API doesn't take it"
        )


def _json(a: OpenAICompatibleAdapter, req: KindRequest, body: dict[str, Any]) -> dict[str, Any]:
    body = {"model": a.deployment.provider_model_id, **body}
    extra = (req.options or {}).get("extra_body") or {}
    if clash := {"model"} & extra.keys():
        raise InferenceError(ErrorCode.CONFIG_ERROR, f"extra_body can't set {', '.join(clash)}")
    return body | extra


_MAGIC = ((b"\x89PNG", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"GIF8", "image/gif"))


def _image_mime(data: bytes, fallback: str) -> str:
    """What the bytes are; WebP is RIFF....WEBP. Some APIs return JPEG whatever the format asked."""
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return next((m for sig, m in _MAGIC if data.startswith(sig)), fallback)


async def _post(a: OpenAICompatibleAdapter, path: str, headers: dict[str, str], **kw: Any) -> Any:
    from evalix.modules.inference.adapters.openai_compatible import http_error

    resp, ms = await a.post(a.url(path), headers, **kw)
    if resp.status_code != 200:
        raise http_error(resp)
    return resp, ms


def _vector(item: dict[str, Any]) -> list[float]:
    e = item.get("embedding")
    if isinstance(e, str):  # encoding_format base64: little-endian float32
        raw = base64.b64decode(e)
        return list(struct.unpack(f"<{len(raw) // 4}f", raw))
    return list(e or [])


async def run(a: OpenAICompatibleAdapter, req: KindRequest) -> KindResponse:
    if req.kind not in a.kinds:
        raise InferenceError(ErrorCode.CONFIG_ERROR, f"{a.name} can't call {req.kind} models yet")
    s = _set(req.settings)
    _refuse_foreign(req, s)
    headers = a.headers()

    if req.kind == "transcription":
        if not req.audio:
            raise InferenceError(ErrorCode.INVALID_REQUEST, "transcription needs an audio file")
        data, mime = req.audio
        form: dict[str, Any] = {"model": a.deployment.provider_model_id}
        for k, v in _json(a, req, s).items():
            form["timestamp_granularities[]" if k == "timestamp_granularities" else k] = v
        headers.pop("content-type", None)  # httpx sets the multipart boundary
        ext = mime.split("/")[-1].replace("mpeg", "mp3")
        resp, ms = await _post(
            a, "audio/transcriptions", headers, data=form, files={"file": (f"audio.{ext}", data, mime)}
        )
        if "json" in resp.headers.get("content-type", ""):
            body = resp.json()
            return KindResponse(req.kind, text=body.get("text", ""), latency_ms=ms, raw=body)
        return KindResponse(req.kind, text=resp.text, latency_ms=ms)

    if req.kind == "speech":
        body = _json(a, req, {"input": req.text or "", **s})
        resp, ms = await _post(a, "audio/speech", headers, json=body)
        mime = AUDIO_MIME.get(s.get("response_format", "mp3"), resp.headers.get("content-type", "audio/mpeg"))
        return KindResponse(req.kind, media=[(resp.content, mime)], latency_ms=ms)

    if req.kind == "image":
        body = _json(a, req, {"prompt": req.text or "", **s})
        resp, ms = await _post(a, "images/generations", headers, json=body)
        out = resp.json()
        mime = f"image/{s.get('output_format', 'png')}"
        images: list[tuple[bytes, str]] = []
        for item in out.get("data") or []:
            if item.get("b64_json"):
                raw = base64.b64decode(item["b64_json"])
                images.append((raw, _image_mime(raw, mime)))
            elif item.get("url"):
                got = await a.http.get(item["url"])
                images.append((got.content, got.headers.get("content-type", mime)))
        if not images:
            raise InferenceError(ErrorCode.EMPTY_RESPONSE, "No image returned", raw=out)
        return KindResponse(req.kind, media=images, latency_ms=ms, raw={"created": out.get("created")})

    if req.kind == "embedding":
        body = _json(a, req, {"input": req.texts, **s})
        resp, ms = await _post(a, "embeddings", headers, json=body)
        out = resp.json()
        rows = sorted(out.get("data") or [], key=lambda d: d.get("index", 0))
        return KindResponse(
            req.kind, vectors=[_vector(r) for r in rows], latency_ms=ms, model_version=out.get("model")
        )

    # rerank
    body = _json(a, req, {"query": req.text or "", "documents": req.texts, **s})
    resp, ms = await _post(a, "rerank", headers, json=body)
    out = resp.json()
    results = out.get("results") or []
    ranking = [(int(r["index"]), float(r.get("relevance_score", r.get("score", 0.0)))) for r in results]
    return KindResponse(req.kind, ranking=sorted(ranking, key=lambda x: -x[1]), latency_ms=ms, raw=out)
