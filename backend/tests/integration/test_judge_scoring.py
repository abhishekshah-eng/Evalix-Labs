"""Scoring a run with an LLM judge, end to end against Postgres, with a fake judge model."""

from __future__ import annotations

import contextlib
import uuid
from typing import Any

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from evalix.modules.datasets.models import Dataset, DatasetSample, DatasetVersion
from evalix.modules.evaluation import judge_eval
from evalix.modules.evaluation.judging import resolve_evaluator
from evalix.modules.evaluation.models import EvaluationRun, EvaluationStatus, SampleScore, ScoreOutcome
from evalix.modules.experiments.models import Experiment, Run, RunStatus
from evalix.modules.inference.adapters import ADAPTERS
from evalix.modules.inference.adapters.base import InferenceAdapter
from evalix.modules.inference.models import InferenceJob, InferenceResult, JobStatus
from evalix.modules.inference.types import ErrorCode, FinishReason, InferenceError, InferenceResponse, Usage
from evalix.modules.inference_configs.models import InferenceConfig
from evalix.modules.judges.schemas import JudgeCreate, Score
from evalix.modules.judges.service import JudgeService
from evalix.modules.prompts.models import PromptTemplate, PromptVersion
from evalix.modules.registry.models import Deployment, Model

from .test_trash import URL

pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")

CALLS: list[str] = []
BROKEN: set[str] = set()  # answers the fake judge fails on


class FakeJudge(InferenceAdapter):
    """Scores 100 when the answer equals the reference, else 0; reports a per-field result."""

    name = "fake_judge"
    requires_api_key = False

    async def generate(self, request: Any) -> InferenceResponse:
        prompt = request.messages[-1]["content"]
        ref, out = prompt.split("|")
        CALLS.append(out)
        if out in BROKEN:
            raise InferenceError(ErrorCode.INVALID_REQUEST, "judge said no")
        ok = ref == out
        reply = (
            f'{{"reasoning": "compared", "fields": {{"answer": {str(ok).lower()}}}, '
            f'"score": {100 if ok else 0}}}'
        )
        return InferenceResponse(
            reply, FinishReason.STOP, Usage(input_tokens=10, output_tokens=5), latency_ms=3
        )


@pytest.fixture
async def maker(monkeypatch):
    engine = create_async_engine(URL)  # type: ignore[arg-type]
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "TRUNCATE judges, experiments, inference_configs, prompt_templates, datasets,"
                " deployments, models CASCADE"
            )
        )
    factory = async_sessionmaker(engine, expire_on_commit=False)

    @contextlib.asynccontextmanager
    async def scope():
        async with factory() as s:
            yield s
            await s.commit()

    monkeypatch.setattr(judge_eval, "session_scope", scope)
    monkeypatch.setattr(judge_eval, "RateLimiter", lambda: None)
    monkeypatch.setitem(ADAPTERS, "fake_judge", FakeJudge)
    CALLS.clear()
    BROKEN.clear()
    yield factory
    await engine.dispose()


async def _setup(factory) -> tuple[uuid.UUID, str]:  # type: ignore[no-untyped-def]
    tag = uuid.uuid4().hex[:6]
    async with factory() as s:
        model = Model(
            slug=f"m-{tag}",
            display_name="Judge",
            provider="test",
            input_price_per_mtok=1,
            output_price_per_mtok=2,
        )
        s.add(model)
        await s.flush()
        dep = Deployment(
            model_id=model.id,
            name=f"j-{tag}",
            pathway="api",
            adapter="fake_judge",
            provider_model_id="x",
            settings={},
        )
        cfg = InferenceConfig(config_key=f"m-{tag}--d", model_id=model.id, name="D", params={}, checksum="c")
        tpl = PromptTemplate(slug=f"p-{tag}", name="P", task_type="chat")
        ds = Dataset(slug=f"d-{tag}", name="D", task_type="chat", loader="x")
        s.add_all([dep, cfg, tpl, ds])
        await s.flush()
        pv = PromptVersion(template_id=tpl.id, version=1, user_template="q", checksum="c")
        dv = DatasetVersion(
            dataset_id=ds.id, version=1, status="ready", num_samples=4, splits={"test": 4}, subsets={}
        )
        s.add_all([pv, dv])
        await s.flush()
        exp = Experiment(
            name="E",
            dataset_version_id=dv.id,
            prompt_version_id=pv.id,
            protocol={},
            manifest={"evaluator": {"name": "exact_match", "version": "1"}},
            manifest_checksum="c",
        )
        s.add(exp)
        await s.flush()
        run = Run(
            experiment_id=exp.id,
            model_id=model.id,
            deployment_id=dep.id,
            inference_config_id=cfg.id,
            status=RunStatus.COMPLETED,
        )
        s.add(run)
        await s.flush()
        # Four rows: two right, one wrong, one with no model output.
        for i, (ref, out) in enumerate([("A", "A"), ("B", "B"), ("C", "X"), ("D", None)]):
            sample = DatasetSample(
                dataset_version_id=dv.id,
                split="test",
                ordinal=i,
                external_id=f"s{i}",
                input={},
                reference={"answer": ref},
            )
            s.add(sample)
            await s.flush()
            job = InferenceJob(
                run_id=run.id,
                sample_id=sample.id,
                job_key=f"{tag}-{i}",
                trace_id="t",
                status=JobStatus.SUCCEEDED if out else JobStatus.FAILED,
            )
            s.add(job)
            await s.flush()
            if out:
                s.add(
                    InferenceResult(
                        job_id=job.id,
                        run_id=run.id,
                        sample_id=sample.id,
                        request={},
                        output_text=out,
                        finish_reason="stop",
                        latency_ms=1,
                    )
                )
        judge = await JudgeService(s).create(
            JudgeCreate(
                name=f"Judge {tag}",
                user_template="{{ reference.answer }}|{{ output }}",
                verdict=Score(min=0, max=100),
                deployment_id=dep.id,
                inference_config_id=cfg.id,
            )
        )
        await s.commit()
        return run.id, f"judge:{judge.slug}"


async def _evaluate(factory, run_id: uuid.UUID, name: str) -> uuid.UUID:  # type: ignore[no-untyped-def]
    async with factory() as s:
        ev = await resolve_evaluator(s, name)
        er = EvaluationRun(
            run_id=run_id, evaluator=ev["name"], evaluator_version=ev["version"], config=ev["config"]
        )
        s.add(er)
        await s.commit()
        return er.id


async def test_judge_scores_a_run_and_resumes_failed_rows(maker) -> None:  # type: ignore[no-untyped-def]
    run_id, name = await _setup(maker)
    BROKEN.add("B")
    eid = await _evaluate(maker, run_id, name)
    await judge_eval.JudgeEvaluation(eid, run_id).run()

    async with maker() as s:
        er = await s.get(EvaluationRun, eid)
        assert er.status == EvaluationStatus.COMPLETED and er.evaluator_version == "v1"
        m = er.metrics
        assert m["primary_metric"] == "mean_score" and m["accuracy"] == 0.5  # mean of 100 and 0; B failed
        assert m["judge"]["calls"] == 3 and m["judge"]["failed"] == 1
        assert m["judge"]["avg_latency_ms"] is not None and m["judge"]["p95_latency_ms"] is not None
        assert m["judge"]["cost_usd"] == pytest.approx(
            2 * (10 * 1 + 5 * 2) / 1e6
        )  # the failed call cost nothing
        assert m["by_field"]["answer"] == {"correct": 1, "total": 2, "accuracy": 0.5}
        outcomes = sorted(
            (await s.scalars(select(SampleScore.outcome).where(SampleScore.evaluation_run_id == eid))).all()
        )
        assert outcomes == sorted(
            [
                ScoreOutcome.CORRECT,
                ScoreOutcome.INCORRECT,
                ScoreOutcome.INVALID,
                ScoreOutcome.INFERENCE_FAILED,
            ]
        )
    assert sorted(CALLS) == ["A", "B", "X"]  # the answers graded; no call for the row without output

    # Resume: only B is graded again; A and C keep their scores.
    BROKEN.clear()
    CALLS.clear()
    async with maker() as s:
        await s.execute(
            text("DELETE FROM sample_scores WHERE evaluation_run_id = :e AND details ? 'judge_error'"),
            {"e": eid},
        )
        await s.commit()
    await judge_eval.JudgeEvaluation(eid, run_id).run()
    assert CALLS == ["B"]
    async with maker() as s:
        er = await s.get(EvaluationRun, eid)
        assert er.metrics["accuracy"] == pytest.approx(2 / 3) and er.metrics["judge"]["failed"] == 0


async def test_a_bad_key_fails_the_evaluation_but_keeps_graded_rows(maker, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    run_id, name = await _setup(maker)
    original = FakeJudge.generate

    async def auth_fails(self, request):  # type: ignore[no-untyped-def]
        if request.messages[-1]["content"].startswith("C|"):
            raise InferenceError(ErrorCode.AUTH_FAILED, "bad key")
        return await original(self, request)

    monkeypatch.setattr(FakeJudge, "generate", auth_fails)
    eid = await _evaluate(maker, run_id, name)
    await judge_eval.JudgeEvaluation(eid, run_id).run()
    async with maker() as s:
        er = await s.get(EvaluationRun, eid)
        assert er.status == EvaluationStatus.FAILED and "AUTH_FAILED" in er.error and "resume" in er.error
        run = await s.get(Run, run_id)
        assert run.status == RunStatus.COMPLETED


async def test_a_second_copy_of_the_same_evaluation_does_not_grade_twice(maker) -> None:  # type: ignore[no-untyped-def]
    # The stream can hand a long evaluation to a second consumer while the first is still grading.
    import asyncio

    run_id, name = await _setup(maker)
    eid = await _evaluate(maker, run_id, name)
    await asyncio.gather(*(judge_eval.JudgeEvaluation(eid, run_id).run() for _ in range(2)))
    async with maker() as s:
        er = await s.get(EvaluationRun, eid)
        assert er.status == EvaluationStatus.COMPLETED, er.error
        n = await s.scalar(
            text("SELECT count(*) FROM sample_scores WHERE evaluation_run_id = :e"), {"e": eid}
        )
        assert n == 4
    assert sorted(CALLS) == ["A", "B", "X"]  # each answer graded once


async def test_setting_prices_fills_in_missing_costs(maker) -> None:  # type: ignore[no-untyped-def]
    from decimal import Decimal

    from evalix.modules.registry.pricing import PricesUpdate, set_prices

    run_id, name = await _setup(maker)
    async with maker() as s:  # the model starts without prices, as Gemini did
        await s.execute(text("UPDATE models SET input_price_per_mtok = NULL, output_price_per_mtok = NULL"))
        await s.execute(
            text(
                "UPDATE inference_results SET input_tokens = 1000, output_tokens = 200,"
                " reasoning_tokens = 300"
            )
        )
        await s.commit()
    eid = await _evaluate(maker, run_id, name)
    await judge_eval.JudgeEvaluation(eid, run_id).run()
    async with maker() as s:
        er = await s.get(EvaluationRun, eid)
        assert er.metrics["judge"]["cost_usd"] is None
        model = await s.scalar(select(Model).join(Run, Run.model_id == Model.id).where(Run.id == run_id))
        out = await set_prices(
            s, model, PricesUpdate(input_price_per_mtok=Decimal("1.25"), output_price_per_mtok=Decimal("10"))
        )
        assert out.results_filled == 3 and out.judge_calls_filled == 3
    async with maker() as s:
        costs = (
            await s.scalars(select(InferenceResult.cost_usd).where(InferenceResult.run_id == run_id))
        ).all()
        assert all(c == Decimal("0.00625") for c in costs), costs  # 1000 × 1.25 + (200 + 300) × 10, per 1M
        er = await s.get(EvaluationRun, eid)
        assert er.metrics["judge"]["cost_usd"] == pytest.approx(3 * (10 * 1.25 + 5 * 10) / 1e6)
