"""Saved benchmarks and run-level actions. Set TEST_DATABASE_URL to an empty, migrated database."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from evalix.core.errors import ConflictError, ValidationError
from evalix.modules.benchmarks.schemas import BenchmarkSave
from evalix.modules.benchmarks.service import BenchmarkService
from evalix.modules.datasets.models import Dataset, DatasetVersion
from evalix.modules.experiments import service as exp_service
from evalix.modules.experiments.models import RunStatus
from evalix.modules.experiments.run_list import list_runs
from evalix.modules.experiments.service import ExperimentService
from evalix.modules.inference_configs.models import InferenceConfig
from evalix.modules.prompts.models import PromptTemplate, PromptVersion
from evalix.modules.registry.models import Deployment, Model
from evalix.modules.trash.service import TrashService

from .test_trash import URL

pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")


class _Queue:
    async def publish(self, _msg: dict) -> None:
        return None


@pytest.fixture
async def session(monkeypatch):
    monkeypatch.setattr(exp_service, "get_queue", lambda _q: _Queue())
    engine = create_async_engine(URL)  # type: ignore[arg-type]
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "TRUNCATE benchmarks, experiments, inference_configs, prompt_templates, datasets,"
                " deployments, models CASCADE"
            )
        )
    async with async_sessionmaker(engine, expire_on_commit=False)() as s:
        yield s
    await engine.dispose()


async def _setup(s: AsyncSession) -> BenchmarkSave:
    tag = uuid.uuid4().hex[:6]
    model = Model(slug=f"m-{tag}", display_name="Model A", provider="test")
    s.add(model)
    await s.flush()
    dep = Deployment(
        model_id=model.id, name="api", pathway="api", adapter="gemini", provider_model_id="x", settings={}
    )
    cfg = InferenceConfig(
        config_key=f"m-{tag}--d", model_id=model.id, name="Default", params={}, checksum="c"
    )
    tpl = PromptTemplate(slug=f"p-{tag}", name="Prompt", task_type="multiple_choice")
    ds = Dataset(slug=f"d-{tag}", name="Data", task_type="multiple_choice", loader="x")
    s.add_all([dep, cfg, tpl, ds])
    await s.flush()
    pv = PromptVersion(template_id=tpl.id, version=1, user_template="{q}", checksum="c")
    dv = DatasetVersion(
        dataset_id=ds.id, version=1, status="ready", num_samples=1, splits={"test": 1}, subsets={}
    )
    s.add_all([pv, dv])
    await s.commit()
    return BenchmarkSave(
        name="My bench",
        dataset_slug=ds.slug,
        prompt_version_id=pv.id,
        targets=[{"deployment_id": dep.id, "inference_config_id": cfg.id}],
        form={"scope": "smoke"},
    )


async def test_save_run_and_version(session: AsyncSession) -> None:
    body = await _setup(session)
    svc = BenchmarkService(session)
    b = await svc.create(body)
    assert (b.benchmark_key, b.version, b.spec["dataset_version"]) == ("my-bench", 1, 1)
    assert b.models == ["Model A"] and b.prompt == "Prompt v1" and b.form == {"scope": "smoke"}
    assert (await svc.create(body)).benchmark_key == "my-bench-2"

    body.description = "edited"
    assert (await svc.update("my-bench", 1, body)).description == "edited"  # unused: in place

    exp = await svc.run("my-bench", None, None)
    assert exp.benchmark_id == b.id and exp.name.startswith("My bench · ")
    with pytest.raises(ConflictError, match="already been run"):
        await svc.update("my-bench", 1, body)
    v2 = await svc.new_version("my-bench", body)
    detail = await svc.get("my-bench")
    assert v2.version == 2 and detail.latest.version == 2 and detail.latest.all_experiments == 1
    assert [e.version for e in detail.experiments] == [1]

    # Deleting the benchmark leaves its experiment, and the dataset, alone.
    await TrashService(session, 14).move("benchmarks", ["my-bench"])
    assert await ExperimentService(session).get(exp.id)


async def test_an_experiment_started_from_the_form_keeps_its_benchmark(session: AsyncSession) -> None:
    from evalix.core.errors import NotFoundError
    from evalix.modules.experiments.schemas import ExperimentCreate

    body = await _setup(session)
    b = await BenchmarkService(session).create(body)
    req = body.model_dump(include={"dataset_slug", "prompt_version_id", "protocol", "targets"})
    exp = await ExperimentService(session).create(
        ExperimentCreate(name="x", start=False, benchmark_id=b.id, **req)
    )
    assert exp.benchmark_id == b.id
    with pytest.raises(NotFoundError):
        await ExperimentService(session).create(
            ExperimentCreate(name="y", start=False, benchmark_id=uuid.uuid4(), **req)
        )


async def test_runs_are_rows_with_their_own_actions_and_trash(session: AsyncSession) -> None:
    body = await _setup(session)
    exp = await BenchmarkService(session).run(
        (await BenchmarkService(session).create(body)).benchmark_key, None, None
    )
    rows = await list_runs(session)
    assert len(rows) == 1 and rows[0].experiment_id == exp.id and rows[0].benchmark_name == "My bench"
    run_id = rows[0].id

    svc = ExperimentService(session)
    await svc.act_on_runs("pause", [run_id])
    assert (await list_runs(session))[0].status == RunStatus.PAUSED
    await svc.act_on_runs("cancel", [run_id])
    assert (await list_runs(session))[0].status == RunStatus.CANCELLED

    trash = TrashService(session, 14)
    await trash.move("runs", [str(run_id)])
    assert await list_runs(session) == []
    items = await trash.items("runs")
    assert [(i.ident, i.name) for i in items] == [(str(run_id), "Model A")]
    await trash.restore("runs", [str(run_id)])
    assert len(await list_runs(session)) == 1


async def test_refuses_a_config_the_model_cannot_run(session: AsyncSession) -> None:
    body = await _setup(session)
    cfg = await session.get(InferenceConfig, body.targets[0].inference_config_id)
    cfg.provider_options = {"anthropic": {}}
    await session.commit()
    with pytest.raises(ValidationError, match="doesn't read"):
        await BenchmarkService(session).create(body)
