"""Cost maths, in exact decimals so tiny per-request costs don't round away."""

from __future__ import annotations

from decimal import Decimal

from evalix.modules.cost.schemas import Cost, EstimateRequest, EstimateResponse, Usage

PER = Decimal(1_000_000)


def cost(usage: Usage, req: EstimateRequest) -> Cost:
    n = req.requests
    cached = usage.input_tokens * req.cache_hit_rate
    written = usage.input_tokens * req.cache_write_rate
    full = usage.input_tokens * req.input_price / PER
    i = (usage.input_tokens - cached - written) * req.input_price / PER
    c = cached * (req.cache_read_price or 0) / PER
    w = written * (req.cache_write_price or 0) / PER
    o = usage.output_tokens * req.output_price / PER
    return Cost(
        input_tokens=usage.input_tokens,
        output_tokens=usage.output_tokens,
        cached_input_tokens=float(cached),
        input_cost=float(i * n),
        cached_input_cost=float(c * n),
        cache_write_tokens=float(written),
        cache_write_cost=float(w * n),
        output_cost=float(o * n),
        cache_savings=float((full - i - c - w) * n),
        per_request=float(i + c + w + o),
        total=float((i + c + w + o) * n),
        total_tokens=(usage.input_tokens + usage.output_tokens) * n,
    )


def estimate(req: EstimateRequest) -> EstimateResponse:
    return EstimateResponse(
        estimate=cost(req.average, req),
        worst_case=cost(req.maximum, req) if req.maximum else None,
        requests=req.requests,
        input_price=float(req.input_price),
        output_price=float(req.output_price),
        cache_read_price=None if req.cache_read_price is None else float(req.cache_read_price),
        cache_hit_rate=float(req.cache_hit_rate),
        cache_write_price=None if req.cache_write_price is None else float(req.cache_write_price),
        cache_write_rate=float(req.cache_write_rate),
        provider=req.provider,
        model_id=req.model_id,
    )
