"""LLM-as-judge evaluators: versions, preview rendering and Trash. Needs TEST_DATABASE_URL."""

from __future__ import annotations

import uuid

import pytest
from pydantic import ValidationError as SchemaError
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from evalix.core.errors import ConflictError, ValidationError
from evalix.modules.datasets.models import Dataset, DatasetSample, DatasetVersion
from evalix.modules.judges.schemas import JudgeCreate, JudgeRender, JudgeVersionCreate, Score
from evalix.modules.judges.service import JudgeService
from evalix.modules.trash.service import TrashService

from .test_trash import URL

pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")

TEMPLATE = "Reference: {{ reference.answer }}\nAnswer: {{ output }}\nQ: {{ question }}"


@pytest.fixture
async def session():
    engine = create_async_engine(URL)  # type: ignore[arg-type]
    async with engine.begin() as conn:
        await conn.execute(text("TRUNCATE judges, datasets CASCADE"))
    async with async_sessionmaker(engine, expire_on_commit=False)() as s:
        yield s
    await engine.dispose()


async def test_versions_and_slug(session: AsyncSession) -> None:
    svc = JudgeService(session)
    judge = await svc.create(JudgeCreate(name="POD judge", user_template=TEMPLATE))
    assert judge.slug == "pod-judge" and judge.versions[0].version == 1
    assert judge.versions[0].verdict == {"type": "pass_fail"}
    assert judge.versions[0].variables == ["output", "question", "reference"]

    same = await svc.add_version(judge, JudgeVersionCreate(user_template=TEMPLATE))
    assert same.version == 1  # identical content keeps the version
    v2 = await svc.add_version(
        judge, JudgeVersionCreate(user_template=TEMPLATE, verdict=Score(min=1, max=5, pass_at=4))
    )
    assert v2.version == 2 and v2.verdict["type"] == "score"
    assert (await svc.create(JudgeCreate(name="POD judge", user_template="x"))).slug == "pod-judge-2"
    with pytest.raises(ConflictError):
        await svc.create(JudgeCreate(slug="pod-judge", name="Again", user_template="x"))
    with pytest.raises(ValidationError):
        await svc.create(JudgeCreate(name="Broken", user_template="{{ output "))
    with pytest.raises(SchemaError):
        Score(min=5, max=1)


async def test_render_preview_with_a_sample(session: AsyncSession) -> None:
    ds = Dataset(slug=f"d-{uuid.uuid4().hex[:6]}", name="Data", task_type="short_answer", loader="x")
    session.add(ds)
    await session.flush()
    dv = DatasetVersion(
        dataset_id=ds.id, version=1, status="ready", num_samples=1, splits={"test": 1}, subsets={}
    )
    session.add(dv)
    await session.flush()
    sample = DatasetSample(
        dataset_version_id=dv.id,
        split="test",
        ordinal=0,
        external_id="s1",
        input={"question": "2+2?"},
        reference={"answer": "4"},
    )
    session.add(sample)
    await session.commit()

    svc = JudgeService(session)
    out = await svc.render(
        JudgeRender(system_prompt="Grade.", user_template=TEMPLATE, sample_id=sample.id, output="5")
    )
    assert out["error"] is None
    assert out["messages"] == [
        {"role": "system", "content": "Grade."},
        {"role": "user", "content": "Reference: 4\nAnswer: 5\nQ: 2+2?"},
    ]
    bad = await svc.render(JudgeRender(user_template="{{ nope }}", sample_id=sample.id))
    assert bad["error"] and "nope" in bad["error"]
    syntax = await svc.render(JudgeRender(user_template="{% if %}"))
    assert syntax["error"] and syntax["variables"] == []


async def test_trash_and_purge(session: AsyncSession) -> None:
    judge = await JudgeService(session).create(JudgeCreate(name="Old judge", user_template=TEMPLATE))
    await session.commit()
    trash = TrashService(session, retention_days=30)
    assert await trash.move("judges", [judge.slug]) == 1
    assert [j.slug for j in await JudgeService(session).list()] == []
    assert [i.ident for i in await trash.items("judges")] == [judge.slug]
    result = await trash.purge("judges", [judge.slug])
    assert result.deleted == [judge.slug]
