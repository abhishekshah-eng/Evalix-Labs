"""Runs an LLM-judge evaluation over a run's stored outputs."""

from __future__ import annotations

import asyncio
import uuid
from collections import defaultdict
from typing import Any

import httpx
from sqlalchemy import Float, Integer, cast, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from evalix.core.logging import get_logger
from evalix.core.time import utcnow
from evalix.db.session import session_scope
from evalix.infra.rate_limiter import RateLimiter
from evalix.modules.datasets.models import DatasetSample
from evalix.modules.evaluation.judging import Graded, JudgeFatal, JudgeRunner
from evalix.modules.evaluation.metrics import ScoredItem, compute_metrics
from evalix.modules.evaluation.models import EvaluationRun, EvaluationStatus, SampleScore, ScoreOutcome
from evalix.modules.experiments.models import Run, RunStatus
from evalix.modules.experiments.service import refresh_experiment_status
from evalix.modules.inference.models import InferenceJob, InferenceResult, JobStatus

log = get_logger(__name__)


def _short(v: Any) -> str | None:
    return None if v is None else str(v)[:200]


def _expected(reference: dict[str, Any] | None) -> str | None:
    if not reference:
        return None
    return _short(reference.get("answer", reference.get("label")))


class JudgeEvaluation:
    def __init__(self, evaluation_run_id: uuid.UUID, run_id: uuid.UUID) -> None:
        self.id = evaluation_run_id
        self.run_id = run_id

    async def run(self) -> None:
        # A long evaluation can be handed to a second consumer (stream reclaim); only one may grade.
        async with session_scope() as lock:
            key = self.id.int & 0x7FFF_FFFF_FFFF_FFFF
            if not await lock.scalar(select(func.pg_try_advisory_lock(key))):
                log.info("judge_evaluation.already_running", evaluation_run_id=str(self.id))
                return
            try:
                await self._run()
            finally:
                await lock.execute(select(func.pg_advisory_unlock(key)))

    async def _run(self) -> None:
        try:
            await self._grade_all()
            await self._finish()
        except JudgeFatal as exc:
            await self._fail(f"The judge can't run: {exc}. Fix it, then resume: graded rows are kept.")
        except Exception as exc:
            log.exception("judge_evaluation.failed", evaluation_run_id=str(self.id))
            await self._fail(f"{type(exc).__name__}: {exc}")

    async def _rows(self) -> tuple[dict[str, Any], list[Any], set[uuid.UUID]]:
        async with session_scope() as session:
            er = await session.get(EvaluationRun, self.id)
            assert er is not None
            rows = (
                await session.execute(
                    select(
                        InferenceJob.id.label("job_id"),
                        InferenceJob.status,
                        InferenceResult.id.label("result_id"),
                        InferenceResult.output_text,
                        DatasetSample.id.label("sample_id"),
                        DatasetSample.subset,
                        DatasetSample.category,
                        DatasetSample.input,
                        DatasetSample.reference,
                        DatasetSample.assets,
                    )
                    .join(DatasetSample, DatasetSample.id == InferenceJob.sample_id)
                    .outerjoin(InferenceResult, InferenceResult.job_id == InferenceJob.id)
                    .where(InferenceJob.run_id == self.run_id, InferenceJob.status != JobStatus.CANCELLED)
                    .order_by(DatasetSample.ordinal)
                )
            ).all()
            done = set(
                (
                    await session.scalars(
                        select(SampleScore.job_id).where(SampleScore.evaluation_run_id == self.id)
                    )
                ).all()
            )
            return er.config, rows, done

    async def _grade_all(self) -> None:
        snapshot, rows, done = await self._rows()
        todo = [r for r in rows if r.job_id not in done]
        total = len(rows)
        await self._progress(len(done), total)
        if not todo:
            return
        async with httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=10.0)) as http:
            runner = JudgeRunner(snapshot, http, RateLimiter())
            async with session_scope() as session:
                await runner.open(session)
            chunk = max(10, runner.deployment.max_concurrency * 3)
            finished = len(done)
            for start in range(0, len(todo), chunk):
                part = todo[start : start + chunk]
                graded = await asyncio.gather(*(self._grade_row(runner, r) for r in part))
                async with session_scope() as session:
                    await session.execute(
                        pg_insert(SampleScore.__table__).on_conflict_do_nothing(
                            index_elements=["evaluation_run_id", "job_id"]
                        ),
                        [self._record(r, g) for r, g in zip(part, graded, strict=True)],
                    )
                finished += len(part)
                await self._progress(finished, total)

    @staticmethod
    async def _grade_row(runner: JudgeRunner, r: Any) -> Graded | None:
        if r.result_id is None:
            return None  # no model output: nothing to grade
        return await runner.grade(
            sample_input=r.input, reference=r.reference, output=r.output_text or "", assets=r.assets
        )

    def _record(self, r: Any, g: Graded | None) -> dict[str, Any]:
        base = {
            "id": uuid.uuid4(),
            "evaluation_run_id": self.id,
            "job_id": r.job_id,
            "result_id": r.result_id,
            "sample_id": r.sample_id,
            "subset": r.subset,
            "category": r.category,
            "extracted_answer": _short(r.output_text),
            "expected_answer": _expected(r.reference),
        }
        if g is None:
            return {
                **base,
                "outcome": ScoreOutcome.INFERENCE_FAILED.value,
                "score": 0.0,
                "is_correct": False,
                "details": {"job_status": str(r.status)},
            }
        details: dict[str, Any] = {
            "judge_reply": (g.reply or "")[:20000] or None,
            "judge_input_tokens": g.input_tokens,
            "judge_output_tokens": g.output_tokens,
            "judge_cost_usd": g.cost_usd,
            "judge_latency_ms": g.latency_ms,
            "judge_attempts": g.attempts,
        }
        if g.verdict is None:
            details["judge_error"] = g.error
            return {
                **base,
                "outcome": ScoreOutcome.INVALID.value,
                "score": 0.0,
                "is_correct": False,
                "details": details,
            }
        v = g.verdict
        details.update(verdict=v.raw, reasoning=v.reasoning, fields=v.fields)
        return {
            **base,
            "outcome": (ScoreOutcome.CORRECT if v.correct else ScoreOutcome.INCORRECT).value,
            "score": v.score,
            "is_correct": v.correct,
            "details": details,
        }

    async def _progress(self, done: int, total: int) -> None:
        async with session_scope() as session:
            usage = await judge_usage(session, self.id)
            er = await session.get(EvaluationRun, self.id)
            if er is not None:
                er.metrics = {
                    **(er.metrics or {}),
                    "progress": {"done": done, "total": total},
                    "judge": usage,
                }

    async def _finish(self) -> None:
        from evalix.modules.evaluation.service import _usage

        async with session_scope() as session:
            scores = (
                await session.execute(
                    select(
                        SampleScore.subset,
                        SampleScore.category,
                        SampleScore.outcome,
                        SampleScore.is_correct,
                        SampleScore.score,
                        SampleScore.details,
                    ).where(SampleScore.evaluation_run_id == self.id)
                )
            ).all()
            metrics = judge_metrics(scores)
            metrics["judge"].update(await judge_latency(session, self.id))
            metrics["usage"] = await _usage(session, self.run_id)
            er = await session.get(EvaluationRun, self.id)
            assert er is not None
            er.metrics = metrics
            er.status = EvaluationStatus.COMPLETED
            er.finished_at = utcnow()
            er.error = None
            await self._settle_run(session)
            log.info(
                "judge_evaluation.completed", evaluation_run_id=str(self.id), accuracy=metrics.get("accuracy")
            )

    async def _fail(self, message: str) -> None:
        async with session_scope() as session:
            er = await session.get(EvaluationRun, self.id)
            if er is not None:
                er.status = EvaluationStatus.FAILED
                er.error = message[:2000]
                er.finished_at = utcnow()
            await self._settle_run(session)

    async def _settle_run(self, session: Any) -> None:
        # Inference is done either way; a failed judge is shown on the evaluation and can be resumed.
        run = await session.get(Run, self.run_id)
        if run is not None and run.status == RunStatus.EVALUATING:
            run.status = RunStatus.COMPLETED
            run.finished_at = utcnow()
            await refresh_experiment_status(session, run.experiment_id)


def judge_metrics(scores: list[Any]) -> dict[str, Any]:
    """Accuracy over the rows the judge graded; judge failures are counted apart, not as wrong."""
    items: list[ScoredItem] = []
    fields: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    failed = calls = inp = out = 0
    bands = {"full": 0, "half_up": 0, "below_half": 0}
    cost: float | None = None
    for s in scores:
        d = s.details or {}
        if s.outcome == ScoreOutcome.INFERENCE_FAILED:
            items.append(ScoredItem(s.subset, s.category, answered=False, valid=False, correct=False))
            continue
        calls += 1
        inp += int(d.get("judge_input_tokens") or 0)
        out += int(d.get("judge_output_tokens") or 0)
        if d.get("judge_cost_usd") is not None:
            cost = (cost or 0.0) + float(d["judge_cost_usd"])
        if d.get("judge_error"):
            failed += 1
            continue
        items.append(
            ScoredItem(
                s.subset, s.category, answered=True, valid=True, correct=bool(s.is_correct), score=s.score
            )
        )
        band = "full" if s.score >= 1 else "half_up" if s.score >= 0.5 else "below_half"
        bands[band] += 1
        for k, ok in (d.get("fields") or {}).items():
            fields[k][0] += int(bool(ok))
            fields[k][1] += 1
    metrics = compute_metrics(items, scored=True)
    metrics["score_bands"] = bands
    metrics["judge"] = {
        "calls": calls,
        "failed": failed,
        "input_tokens": inp,
        "output_tokens": out,
        "cost_usd": cost,
    }
    metrics["by_field"] = {
        k: {"correct": c, "total": n, "accuracy": c / n if n else None}
        for k, (c, n) in sorted(fields.items())
    }
    return metrics


def _num(key: str, kind: Any = Float) -> Any:
    return cast(SampleScore.details[key].astext, kind)


async def judge_latency(session: Any, evaluation_run_id: uuid.UUID) -> dict[str, float | None]:
    lat = _num("judge_latency_ms")
    row = (
        await session.execute(
            select(func.avg(lat), func.percentile_cont(0.95).within_group(lat)).where(
                SampleScore.evaluation_run_id == evaluation_run_id,
                SampleScore.details.has_key("judge_latency_ms"),
            )
        )
    ).one()
    return {
        "avg_latency_ms": float(row[0]) if row[0] is not None else None,
        "p95_latency_ms": float(row[1]) if row[1] is not None else None,
    }


async def judge_usage(session: Any, evaluation_run_id: uuid.UUID) -> dict[str, Any]:
    """The judge's calls so far: tokens, cost and latency, from the rows already saved."""
    graded = SampleScore.outcome != ScoreOutcome.INFERENCE_FAILED
    row = (
        await session.execute(
            select(
                func.count().filter(graded),
                func.count().filter(SampleScore.details.has_key("judge_error")),
                func.coalesce(func.sum(_num("judge_input_tokens", Integer)), 0),
                func.coalesce(func.sum(_num("judge_output_tokens", Integer)), 0),
                func.sum(_num("judge_cost_usd")),
            ).where(SampleScore.evaluation_run_id == evaluation_run_id)
        )
    ).one()
    return {
        "calls": int(row[0]),
        "failed": int(row[1]),
        "input_tokens": int(row[2]),
        "output_tokens": int(row[3]),
        "cost_usd": float(row[4]) if row[4] is not None else None,
        **await judge_latency(session, evaluation_run_id),
    }
