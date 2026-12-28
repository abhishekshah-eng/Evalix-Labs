"""Images that go to the model with a prompt.

By default a sample's images are attachments: each adapter sends them in its own request format
(Gemini ``inlineData``, OpenAI ``image_url``, Anthropic ``image`` blocks). A prompt that uses the
``images`` variable gets them inline instead, as base64 data URLs in its text. Stored requests keep
only ``{{sha256, mime}}`` references or ``⟦image:<sha256>⟧`` tokens, never the bytes.
"""

from __future__ import annotations

import base64
import re
from collections import OrderedDict
from typing import Any

from sqlalchemy import select

from evalix.db.session import session_scope
from evalix.infra.storage import ObjectStore
from evalix.modules.dataset_imports.models import DatasetAsset
from evalix.modules.inference.types import ErrorCode, InferenceError

TOKEN = re.compile(r"⟦image:([0-9a-f]{64})⟧")


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


def token(sha256: str) -> str:
    return f"⟦image:{sha256}⟧"


def sample_images(assets: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """The sample's image attachments, in record order: ``[{sha256, mime, asset_id}]``."""
    out = []
    for a in assets or []:
        if a.get("kind") == "image" and a.get("sha256"):
            mime = a.get("mime") or "image/jpeg"
            out.append({"sha256": a["sha256"], "mime": mime, "asset_id": a.get("asset_id")})
    return out


def data_url(mime: str, data: bytes) -> str:
    return f"data:{mime};base64,{b64(data)}"


def inline_tokens(
    messages: list[dict[str, Any]], media: dict[str, bytes], mimes: dict[str, str]
) -> list[dict[str, Any]]:
    """Copy of ``messages`` with each image token replaced by its data URL, for sending."""

    def sub(text: str) -> str:
        return TOKEN.sub(lambda m: data_url(mimes.get(m.group(1), "image/jpeg"), media[m.group(1)]), text)

    return [{**m, "content": sub(m["content"])} if TOKEN.search(m["content"]) else m for m in messages]


def parts(message: dict[str, Any], media: dict[str, bytes]) -> list[tuple[str, str, bytes]]:
    """A message's attachments as ``(mime, sha256, bytes)``."""
    return [(a["mime"], a["sha256"], media[a["sha256"]]) for a in message.get("attachments") or []]


class MediaLoader:
    """Reads image bytes from the object store, with a small in-memory cache shared across jobs."""

    def __init__(self, store: ObjectStore, max_request_bytes: int, cache_bytes: int = 256 * 1024**2) -> None:
        self.store = store
        self.max_request_bytes = max_request_bytes
        self.cache_bytes = cache_bytes
        self._cache: OrderedDict[str, bytes] = OrderedDict()
        self._cached = 0

    async def load(self, images: list[dict[str, Any]]) -> dict[str, bytes]:
        missing = [i for i in images if i["sha256"] not in self._cache]
        if missing:
            async with session_scope() as session:
                rows = (
                    await session.execute(
                        select(DatasetAsset.sha256, DatasetAsset.storage_key).where(
                            DatasetAsset.sha256.in_({i["sha256"] for i in missing})
                        )
                    )
                ).all()
            keys = dict(rows)
            for i in missing:
                key = keys.get(i["sha256"])
                if key is None:
                    raise InferenceError(
                        ErrorCode.INVALID_REQUEST, f"Image {i['sha256'][:12]}… is not in storage"
                    )
                self._put(i["sha256"], await self.store.get_bytes(key))
        out = {i["sha256"]: self._get(i["sha256"]) for i in images}
        total = sum(len(b) for b in out.values())
        if total > self.max_request_bytes:
            raise InferenceError(
                ErrorCode.INVALID_REQUEST,
                f"Images total {total / 2**20:.1f} MB; "
                f"the limit per request is {self.max_request_bytes / 2**20:.0f} MB",
            )
        return out

    def _get(self, sha: str) -> bytes:
        self._cache.move_to_end(sha)
        return self._cache[sha]

    def _put(self, sha: str, data: bytes) -> None:
        self._cache[sha] = data
        self._cached += len(data)
        while self._cached > self.cache_bytes and len(self._cache) > 1:
            _, old = self._cache.popitem(last=False)
            self._cached -= len(old)
