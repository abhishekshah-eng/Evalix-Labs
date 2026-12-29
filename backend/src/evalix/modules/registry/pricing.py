"""Setting a model's prices, and filling in the costs of calls made before it had any."""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.modules.registry.models import Model


class PricesUpdate(BaseModel):
    input_price_per_mtok: Decimal | None = Field(None, ge=0, description="USD per 1M input tokens")
    output_price_per_mtok: Decimal | None = Field(
        None, ge=0, description="USD per 1M output tokens (thinking is billed as output)"
    )
    backfill: bool = Field(
        True, description="Fill in costs for past calls that have none; known costs are kept"
    )


class PricesOut(BaseModel):
    results_filled: int = 0
    judge_calls_filled: int = 0


# Same formula as the executor and the judge: thinking tokens are billed as output.
_FILL_RESULTS = text("""
UPDATE inference_results ir
SET cost_usd = round(((coalesce(ir.input_tokens, 0) * CAST(:inp AS numeric)
                     + (coalesce(ir.output_tokens, 0) + coalesce(ir.reasoning_tokens, 0))
                       * CAST(:out AS numeric))
                     / 1e6)::numeric, 8)
FROM runs r
WHERE ir.run_id = r.id AND r.model_id = :model_id AND ir.cost_usd IS NULL
""")

_FILL_JUDGE = text("""
UPDATE sample_scores s
SET details = jsonb_set(s.details, '{judge_cost_usd}', to_jsonb(round(((
        coalesce((s.details->>'judge_input_tokens')::numeric, 0) * CAST(:inp AS numeric)
      + coalesce((s.details->>'judge_output_tokens')::numeric, 0) * CAST(:out AS numeric))
      / 1e6)::numeric, 8)))
FROM evaluation_runs e
WHERE s.evaluation_run_id = e.id AND e.config->'model'->>'slug' = :slug
  AND s.details ? 'judge_input_tokens'
  AND (s.details->'judge_cost_usd' IS NULL OR s.details->'judge_cost_usd' = 'null'::jsonb)
""")

# Totals shown on the run page come from the evaluation's metrics, so refresh them too.
_REFRESH_RUN_COST = text("""
UPDATE evaluation_runs e
SET metrics = jsonb_set(e.metrics, '{usage,cost_usd}',
        coalesce((SELECT to_jsonb(sum(ir.cost_usd)::float) FROM inference_results ir
                  WHERE ir.run_id = e.run_id), 'null'::jsonb))
FROM runs r
WHERE e.run_id = r.id AND r.model_id = :model_id AND e.metrics ? 'usage'
""")

_REFRESH_JUDGE_COST = text("""
UPDATE evaluation_runs e
SET metrics = jsonb_set(e.metrics, '{judge,cost_usd}',
        coalesce((SELECT to_jsonb(sum((s.details->>'judge_cost_usd')::float)) FROM sample_scores s
                  WHERE s.evaluation_run_id = e.id AND s.details->>'judge_cost_usd' IS NOT NULL),
                 'null'::jsonb))
WHERE e.config->'model'->>'slug' = :slug AND e.metrics ? 'judge'
""")


async def set_prices(session: AsyncSession, model: Model, body: PricesUpdate) -> PricesOut:
    model.input_price_per_mtok = body.input_price_per_mtok
    model.output_price_per_mtok = body.output_price_per_mtok
    out = PricesOut()
    if body.backfill and body.input_price_per_mtok is not None and body.output_price_per_mtok is not None:
        p: dict[str, Any] = {
            "inp": body.input_price_per_mtok,
            "out": body.output_price_per_mtok,
            "model_id": model.id,
            "slug": model.slug,
        }
        out.results_filled = (await session.execute(_FILL_RESULTS, p)).rowcount or 0
        out.judge_calls_filled = (await session.execute(_FILL_JUDGE, p)).rowcount or 0
        await session.execute(_REFRESH_RUN_COST, {"model_id": model.id})
        await session.execute(_REFRESH_JUDGE_COST, {"slug": model.slug})
    await session.commit()
    return out
