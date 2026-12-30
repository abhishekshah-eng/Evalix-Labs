"""Updating a config version in place. Set TEST_DATABASE_URL to an empty, migrated database."""

from __future__ import annotations

import pytest

from evalix.core.errors import ConflictError
from evalix.modules.inference_configs.service import InferenceConfigService

from .test_trash import URL, _world, session  # noqa: F401  (session is a fixture)

pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")


def _yaml(key: str, model: str, tokens: int) -> str:
    return f"id: {key}\nmodel: {model}\nname: Default\ngeneration:\n  max_output_tokens: {tokens}\n"


async def test_unused_version_updates_in_place(session) -> None:  # noqa: F811
    w = await _world(session, used=False)
    key, slug = w["cfg"].config_key, w["model"].slug  # type: ignore[attr-defined]
    svc = InferenceConfigService(session)
    cfg = await svc.edit_version(key, 1, _yaml(key, slug, 2048))
    assert cfg.version == 1 and cfg.params["max_output_tokens"] == 2048
    assert len(await svc.versions(key)) == 1

    with pytest.raises(ConflictError, match="id must stay"):
        await svc.edit_version(key, 1, _yaml(f"{slug}--other", slug, 2048))


async def test_used_version_is_frozen(session) -> None:  # noqa: F811
    w = await _world(session, used=True)
    key, slug = w["cfg"].config_key, w["model"].slug  # type: ignore[attr-defined]
    svc = InferenceConfigService(session)
    assert (await svc.usage([w["cfg"].id])) == {w["cfg"].id: 1}  # type: ignore[attr-defined]
    with pytest.raises(ConflictError, match="used by 1 experiment"):
        await svc.edit_version(key, 1, _yaml(key, slug, 2048))


async def test_usage_by_key_counts_every_version(session) -> None:  # noqa: F811
    w = await _world(session, used=True)
    key = w["cfg"].config_key  # type: ignore[attr-defined]
    svc = InferenceConfigService(session)
    assert await svc.usage_by_key([key, "no-such-config"]) == {key: (1, 1)}
