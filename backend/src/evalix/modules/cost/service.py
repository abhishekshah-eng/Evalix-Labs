"""Cost maths, in exact decimals so tiny per-request costs don't round away."""

from __future__ import annotations

from decimal import Decimal

from evalix.modules.cost.schemas import Cost, EstimateRequest, EstimateResponse, Usage

PER = Decimal(1_000_000)


def cost(usage: Usage, input_price: Decimal, output_price: Decimal, requests: int) -> Cost:
    i = usage.input_tokens * input_price / PER
    o = usage.output_tokens * output_price / PER
    return Cost(
        input_tokens=usage.input_tokens,
        output_tokens=usage.output_tokens,
        input_cost=float(i * requests),
        output_cost=float(o * requests),
        per_request=float(i + o),
        total=float((i + o) * requests),
        total_tokens=(usage.input_tokens + usage.output_tokens) * requests,
    )


def estimate(req: EstimateRequest) -> EstimateResponse:
    args = (req.input_price, req.output_price, req.requests)
    return EstimateResponse(
        estimate=cost(req.average, *args),
        worst_case=cost(req.maximum, *args) if req.maximum else None,
        requests=req.requests,
        input_price=float(req.input_price),
        output_price=float(req.output_price),
        provider=req.provider,
        model_id=req.model_id,
    )
