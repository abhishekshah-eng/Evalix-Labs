"""Cost maths, in exact decimals so tiny per-request costs don't round away."""

from __future__ import annotations

from decimal import ROUND_CEILING, Decimal

from evalix.modules.cost.schemas import Caching, Cost, EstimateRequest, EstimateResponse, Usage

PER = Decimal(1_000_000)


def cache_writes(c: Caching, requests: int, duration: Decimal | None) -> int:
    """How many requests write the prefix to the cache. The rest read it."""
    if c.prefix_share == 0 or c.ttl_minutes is None or duration is None:
        return 0  # no TTL: the write overhead is ignored
    gap = duration / requests  # minutes between requests, spread evenly
    if gap > c.ttl_minutes:
        return requests  # the cache expires before the next request every time
    if c.refresh_on_hit:
        return 1
    rewrites = (duration / c.ttl_minutes).to_integral_value(rounding=ROUND_CEILING)
    return min(requests, max(1, int(rewrites)))


def cost(usage: Usage, req: EstimateRequest) -> Cost:
    n, c = req.requests, req.caching
    full = usage.input_tokens * req.input_price / PER * n
    out = usage.output_tokens * req.output_price / PER * n
    prefix = usage.input_tokens * (c.prefix_share if c else Decimal(0))
    writes = cache_writes(c, n, req.duration_minutes) if c else 0
    hits = n - writes if prefix else 0
    rest = (usage.input_tokens - prefix) * req.input_price / PER * n
    read = prefix * (c.read_price if c else 0) / PER * hits
    write_price = c.write_price if c and c.write_price is not None else req.input_price
    write = prefix * write_price / PER * writes
    total = rest + read + write + out
    hours = req.duration_minutes / 60 if req.duration_minutes else None
    return Cost(
        input_tokens=usage.input_tokens,
        output_tokens=usage.output_tokens,
        cached_prefix_tokens=float(prefix),
        cache_writes=writes,
        cache_hits=hits,
        input_cost=float(rest),
        cache_read_cost=float(read),
        cache_write_cost=float(write),
        output_cost=float(out),
        cache_savings=float(full - rest - read - write),
        per_request=float(total / n),
        total=float(total),
        total_tokens=(usage.input_tokens + usage.output_tokens) * n,
        per_hour=float(total / hours) if hours else None,
        per_day=float(total / hours * 24) if hours else None,
    )


def estimate(req: EstimateRequest) -> EstimateResponse:
    return EstimateResponse(
        estimate=cost(req.average, req),
        worst_case=cost(req.maximum, req) if req.maximum else None,
        requests=req.requests,
        duration_minutes=float(req.duration_minutes) if req.duration_minutes else None,
        input_price=float(req.input_price),
        output_price=float(req.output_price),
        caching=req.caching,
        provider=req.provider,
        model_id=req.model_id,
    )
