"""Before scoring a whole run with a judge: estimate the cost, or try it on a few rows."""

from __future__ import annotations

import uuid
from typing import Any

import httpx
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.core.errors import ValidationError
from evalix.modules.datasets.models import DatasetSample
from evalix.modules.evaluation.judging import JudgeFatal, JudgeRunner, is_judge, resolve_evaluator
from evalix.modules.inference.models import InferenceJob, InferenceResult

SAMPLE_FOR_ESTIMATE = 20


class JudgeEstimate(BaseModel):
    evaluator: str
    version: str
    calls: int
    input_tokens: int
    output_tokens: int
    cost_usd: float | None
    judge_model: str


class JudgeTrial(BaseModel):
    evaluator: str
    limit: int = Field(5, ge=1, le=20)


class TrialRow(BaseModel):
    sample_id: uuid.UUID
    external_id: str
    output: str | None
    expected: str | None
    correct: bool | None
    verdict: Any = None
    reasoning: str | None = None
    fields: dict[str, bool] | None = None
    error: str | None = None
    reply: str | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float | None = None


class JudgeTrialOut(BaseModel):
    evaluator: str
    version: str
    rows: list[TrialRow]


async def _answered(session: AsyncSession, run_id: uuid.UUID, limit: int | None) -> list[Any]:
    stmt = (
        select(
            DatasetSample.id,
            DatasetSample.external_id,
            DatasetSample.input,
            DatasetSample.reference,
            DatasetSample.assets,
            InferenceResult.output_text,
        )
        .join(InferenceJob, InferenceJob.sample_id == DatasetSample.id)
        .join(InferenceResult, InferenceResult.job_id == InferenceJob.id)
        .where(InferenceJob.run_id == run_id)
        .order_by(DatasetSample.ordinal)
    )
    if limit:
        stmt = stmt.limit(limit)
    return list((await session.execute(stmt)).all())


async def _judge(session: AsyncSession, evaluator: str) -> dict[str, Any]:
    if not is_judge(evaluator):
        raise ValidationError("Only LLM judges need an estimate or a trial")
    return await resolve_evaluator(session, evaluator)


async def estimate(session: AsyncSession, run_id: uuid.UUID, evaluator: str) -> JudgeEstimate:
    ev = await _judge(session, evaluator)
    snap = ev["config"]
    calls = await session.scalar(select(func.count()).where(InferenceResult.run_id == run_id))
    runner = JudgeRunner.__new__(JudgeRunner)  # rendering only: no client or credentials needed
    runner.spec = snap
    rows = await _answered(session, run_id, SAMPLE_FOR_ESTIMATE)
    chars = [
        sum(len(m.content) for m in runner.messages(r.input, r.reference, r.output_text or "", None))
        for r in rows
    ]
    per_in = (sum(chars) / len(chars) / 4) if chars else 0  # ~4 characters per token
    opts = snap["inference_config"]
    budget = (opts.get("provider_options") or {}).get("gemini", {}).get("thinking_budget") or 0
    per_out = 250 + max(int(budget), 0)
    n = int(calls or 0)
    m = snap["model"]
    cost = None
    if m.get("input_price_per_mtok") is not None and m.get("output_price_per_mtok") is not None:
        cost = n * (per_in * m["input_price_per_mtok"] + per_out * m["output_price_per_mtok"]) / 1e6
    return JudgeEstimate(
        evaluator=ev["name"],
        version=ev["version"],
        calls=n,
        input_tokens=int(n * per_in),
        output_tokens=int(n * per_out),
        cost_usd=cost,
        judge_model=m["display_name"],
    )


async def trial(session: AsyncSession, run_id: uuid.UUID, body: JudgeTrial) -> JudgeTrialOut:
    ev = await _judge(session, body.evaluator)
    rows = await _answered(session, run_id, body.limit)
    out: list[TrialRow] = []
    async with httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=10.0)) as http:
        runner = JudgeRunner(ev["config"], http)
        await runner.open(session)
        for r in rows:
            try:
                g = await runner.grade(
                    sample_input=r.input, reference=r.reference, output=r.output_text or "", assets=r.assets
                )
            except JudgeFatal as exc:
                raise ValidationError(f"The judge can't run: {exc}") from exc
            v = g.verdict
            out.append(
                TrialRow(
                    sample_id=r.id,
                    external_id=r.external_id,
                    output=r.output_text,
                    expected=str((r.reference or {}).get("answer", "")) or None,
                    correct=v.correct if v else None,
                    verdict=v.raw if v else None,
                    reasoning=v.reasoning if v else None,
                    fields=v.fields if v else None,
                    error=g.error,
                    reply=g.reply,
                    input_tokens=g.input_tokens,
                    output_tokens=g.output_tokens,
                    cost_usd=g.cost_usd,
                )
            )
    return JudgeTrialOut(evaluator=ev["name"], version=ev["version"], rows=out)
