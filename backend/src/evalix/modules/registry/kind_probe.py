"""The smallest useful request for each model kind, for "Test connection", and its summary."""

from __future__ import annotations

import io
import wave
from typing import Any

from evalix.modules.inference.types import ErrorCode, InferenceError, KindRequest, KindResponse

# Only what a call can't go without: speech needs a voice (OpenAI SDK: alloy; Gemini docs: Kore).
_VOICE = {"gemini": "Kore", "vertex_ai": "Kore"}


def silent_wav(seconds: float = 1.0, rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"\x00\x00" * int(seconds * rate))
    return buf.getvalue()


def probe(kind: str, adapter: str, settings: dict[str, Any] | None = None) -> KindRequest:
    s = settings or ({"voice": _VOICE.get(adapter, "alloy")} if kind == "speech" else {})
    if kind == "transcription":
        return KindRequest(kind, s, audio=(silent_wav(), "audio/wav"))
    if kind == "speech":
        return KindRequest(kind, s, text="OK")
    if kind == "image":
        return KindRequest(kind, s, text="A small red circle on a white background")
    if kind == "embedding":
        return KindRequest(kind, s, texts=["OK"])
    if kind == "rerank":
        return KindRequest(kind, s, text="ok", texts=["ok", "no"])
    raise InferenceError(ErrorCode.CONFIG_ERROR, f"Testing {kind} models isn't supported yet")


def summary(resp: KindResponse) -> dict[str, Any]:
    out: dict[str, Any] = {"ok": True, "kind": resp.kind, "latency_ms": resp.latency_ms}
    out["model_version"] = resp.model_version
    if resp.kind == "transcription":
        out["reply"] = (resp.text or "").strip()[:200]
    elif resp.media:
        out["reply"] = (
            f"{len(resp.media)} {resp.media[0][1]} file(s), {sum(len(b) for b, _ in resp.media):,} bytes"
        )
    elif resp.vectors:
        out["reply"] = f"{len(resp.vectors)} vector(s) of {len(resp.vectors[0])} numbers"
    elif resp.ranking:
        out["reply"] = "ranked: " + ", ".join(f"#{i} {s:.3f}" for i, s in resp.ranking[:3])
    return out
