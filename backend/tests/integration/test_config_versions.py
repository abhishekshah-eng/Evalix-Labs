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


async def test_config_for_unregistered_model_saves_and_links_later(session) -> None:  # noqa: F811
    import uuid

    from evalix.modules.registry.models import Model

    slug = f"later-{uuid.uuid4().hex[:8]}"
    svc = InferenceConfigService(session)
    res = await svc.register(_yaml(f"{slug}--v1", slug, 512))
    assert res.created and res.config.model_id is None

    model = Model(slug=slug, display_name="Later", provider="test")
    session.add(model)
    await session.flush()
    await session.refresh(res.config)
    assert res.config.model_id == model.id


async def test_config_kind_must_match_the_model(session) -> None:  # noqa: F811
    import uuid

    from evalix.modules.inference_configs.parser import ConfigError
    from evalix.modules.registry.models import Model

    slug = f"tts-{uuid.uuid4().hex[:8]}"
    session.add(Model(slug=slug, display_name="A voice", provider="test", metadata_={"kind": "speech"}))
    await session.flush()
    svc = InferenceConfigService(session)
    with pytest.raises(ConfigError, match="speech model"):
        await svc.register(_yaml(f"{slug}--v1", slug, 512))
    res = await svc.register(
        f"id: {slug}--v2\nmodel: {slug}\nname: Voice\nkind: speech\nspeech:\n  voice: alloy\n"
    )
    assert res.created and res.config.kind == "speech" and res.config.params["voice"] == "alloy"
