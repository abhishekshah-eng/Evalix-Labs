"""Trash against a real Postgres. Set TEST_DATABASE_URL to an empty, migrated database."""

from __future__ import annotations

import os
import uuid
from datetime import timedelta

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from frontierlm.core.errors import ConflictError
from frontierlm.core.time import utcnow
from frontierlm.db import models as _all_models  # noqa: F401  (registers every table)
from frontierlm.modules.datasets.models import Dataset, DatasetVersion
from frontierlm.modules.experiments.models import Experiment, Run
from frontierlm.modules.inference_configs.models import InferenceConfig
from frontierlm.modules.inference_configs.service import InferenceConfigService
from frontierlm.modules.prompts.models import PromptTemplate, PromptVersion
from frontierlm.modules.registry.models import Deployment, Model
from frontierlm.modules.registry.service import RegistryService
from frontierlm.modules.trash.service import TrashService

URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")

TABLES = "experiments, inference_configs, prompt_templates, datasets, deployments, models"


@pytest.fixture
async def session():
    engine = create_async_engine(URL)  # type: ignore[arg-type]
    async with engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {TABLES} CASCADE"))
    async with async_sessionmaker(engine, expire_on_commit=False)() as s:
        yield s
    await engine.dispose()


async def _world(s: AsyncSession, *, used: bool) -> dict[str, object]:
    """A model with a config, a prompt and a dataset, plus one experiment using them if ``used``."""
    tag = uuid.uuid4().hex[:6]
    model = Model(slug=f"m-{tag}", display_name="Model", provider="test")
    s.add(model)
    await s.flush()
    dep = Deployment(
        model_id=model.id, name="api", pathway="api", adapter="x", provider_model_id="x", settings={}
    )
    cfg = InferenceConfig(
        config_key=f"m-{tag}--default", model_id=model.id, name="Default", params={}, checksum="c"
    )
    tpl = PromptTemplate(slug=f"p-{tag}", name="Prompt", task_type="multiple_choice")
    ds = Dataset(slug=f"d-{tag}", name="Data", task_type="multiple_choice", loader="x")
    s.add_all([dep, cfg, tpl, ds])
    await s.flush()
    pv = PromptVersion(template_id=tpl.id, version=1, user_template="{q}", checksum="c")
    dv = DatasetVersion(dataset_id=ds.id, version=1, status="ready", num_samples=0, splits={}, subsets={})
    s.add_all([pv, dv])
    await s.flush()
    exp = None
    if used:
        exp = Experiment(
            name="E",
            dataset_version_id=dv.id,
            prompt_version_id=pv.id,
            protocol={},
            manifest={},
            manifest_checksum="c",
        )
        s.add(exp)
        await s.flush()
        s.add(Run(experiment_id=exp.id, model_id=model.id, deployment_id=dep.id, inference_config_id=cfg.id))
    await s.commit()
    return {"model": model, "cfg": cfg, "tpl": tpl, "ds": ds, "exp": exp}


async def test_trash_hides_and_restore_brings_back(session: AsyncSession) -> None:
    w = await _world(session, used=False)
    trash = TrashService(session, retention_days=14)
    slug = w["model"].slug  # type: ignore[attr-defined]
    assert slug in [m.slug for m in await RegistryService(session).list_models()]

    await trash.move("models", [slug])
    assert slug not in [m.slug for m in await RegistryService(session).list_models()]
    items = await trash.items()
    assert [(i.kind, i.ident) for i in items] == [("models", slug)]
    assert items[0].purge_at - items[0].deleted_at == timedelta(days=14)
    assert items[0].kept_because == "Used by 1 config"

    await trash.restore("models", [slug])
    assert slug in [m.slug for m in await RegistryService(session).list_models()]
    assert await trash.items() == []


async def test_purge_keeps_items_a_past_experiment_uses(session: AsyncSession) -> None:
    w = await _world(session, used=True)
    trash = TrashService(session, retention_days=14)
    tpl, key = w["tpl"].slug, w["cfg"].config_key  # type: ignore[attr-defined]
    await trash.move("prompts", [tpl])
    await trash.move("configs", [key])

    r = await trash.purge("prompts", [tpl])
    assert r.deleted == [] and r.kept == {tpl: "Used by 1 experiment"}

    # Once the experiment is gone, its prompt and config can go too.
    await trash.move("experiments", [str(w["exp"].id)])  # type: ignore[attr-defined]
    r = await trash.purge_all()
    assert sorted(r.deleted) == sorted([str(w["exp"].id), tpl, key])  # type: ignore[attr-defined]
    assert await session.scalar(select(PromptTemplate).where(PromptTemplate.slug == tpl)) is None


async def test_purge_expired_respects_retention(session: AsyncSession) -> None:
    w = await _world(session, used=False)
    trash = TrashService(session, retention_days=14)
    ds = w["ds"].slug  # type: ignore[attr-defined]
    await trash.move("datasets", [ds])
    assert await trash.purge_expired() == 0

    await session.execute(
        text("UPDATE datasets SET deleted_at = :at WHERE slug = :s"),
        {"at": utcnow() - timedelta(days=15), "s": ds},
    )
    await session.commit()
    assert await trash.purge_expired() == 1
    assert await session.scalar(select(Dataset).where(Dataset.slug == ds)) is None


async def test_trashed_config_is_not_revived_by_sync(session: AsyncSession) -> None:
    w = await _world(session, used=False)
    key, slug = w["cfg"].config_key, w["model"].slug  # type: ignore[attr-defined]
    await TrashService(session, retention_days=14).move("configs", [key])
    doc = f"id: {key}\nmodel: {slug}\nname: Changed\ngeneration:\n  temperature: 0.5\n"
    svc = InferenceConfigService(session)
    r = await svc.register(doc, source="repo:x.yaml")
    assert r.created is False
    with pytest.raises(ConflictError):
        await svc.register(doc, source="api")
