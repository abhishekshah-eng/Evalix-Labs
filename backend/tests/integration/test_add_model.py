"""Adding the same model twice. Set TEST_DATABASE_URL to an empty, migrated database."""

from __future__ import annotations

import pytest

from frontierlm.core.errors import ConflictError
from frontierlm.modules.registry import providers
from frontierlm.modules.registry.models import Deployment

from .test_trash import URL, session  # noqa: F401  (session is a fixture)

pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")


def _body(provider: str, **kw) -> providers.IntegrationCreate:
    return providers.IntegrationCreate(
        provider=provider, model_id="dup-model-1", display_name="Dup", credential_env="SOME_KEY", **kw
    )


async def test_same_provider_twice_is_refused_another_provider_is_a_new_row(session, monkeypatch) -> None:  # noqa: F811
    monkeypatch.setenv("SOME_KEY", "not-a-real-key")
    model = await providers.create_integration(session, _body("gemini"))
    with pytest.raises(ConflictError, match="already exists"):
        await providers.create_integration(session, _body("gemini"))
    again = await providers.create_integration(session, _body("openai"))
    assert again.id == model.id
    deps = (await session.scalars(Deployment.__table__.select().where(Deployment.model_id == model.id))).all()
    assert len(deps) == 2


async def test_another_vertex_project_is_a_new_row(session, monkeypatch) -> None:  # noqa: F811
    monkeypatch.setenv("SOME_KEY", "not-a-real-key")
    vertex = dict(client_id="c", client_secret="s", refresh_token="r", location="us-central1")
    await providers.create_integration(session, _body("vertex_ai", project_id="proj-one", **vertex))
    await providers.create_integration(session, _body("vertex_ai", project_id="proj-two", **vertex))
    with pytest.raises(ConflictError):
        await providers.create_integration(session, _body("vertex_ai", project_id="proj-one", **vertex))
