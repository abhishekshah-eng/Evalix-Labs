"""Cost estimate request and response."""

from __future__ import annotations

from decimal import Decimal

from pydantic import BaseModel, Field, model_validator

Price = Decimal  # USD per 1M tokens
MAX_PRICE = Decimal(100_000)
MAX_TOKENS = 100_000_000
MAX_REQUESTS = 1_000_000_000_000
MAX_MINUTES = Decimal(525_600 * 10)  # ten years


class Usage(BaseModel):
    """Tokens in one request."""

    input_tokens: int = Field(0, ge=0, le=MAX_TOKENS)
    output_tokens: int = Field(0, ge=0, le=MAX_TOKENS)


class Caching(BaseModel):
    """Prompt caching: a prefix of every prompt is written to the cache once, then read until it expires."""

    read_price: Price = Field(ge=0, le=MAX_PRICE, description="USD per 1M tokens read from cache")
    # tokens written are billed at this price; without one, a write costs the normal input price
    write_price: Price | None = Field(None, ge=0, le=MAX_PRICE)
    prefix_share: Decimal = Field(ge=0, le=1, description="Share of each prompt that is cached")
    # without a TTL the write overhead is ignored and every request reads the prefix
    ttl_minutes: Decimal | None = Field(None, gt=0, le=MAX_MINUTES)
    # a hit resets the TTL (Anthropic, OpenAI); off means the cache is rewritten every TTL
    refresh_on_hit: bool = True


class EstimateRequest(BaseModel):
    input_price: Price = Field(ge=0, le=MAX_PRICE, description="USD per 1M input tokens")
    output_price: Price = Field(ge=0, le=MAX_PRICE, description="USD per 1M output tokens")
    average: Usage
    maximum: Usage | None = None
    requests: int = Field(1, ge=1, le=MAX_REQUESTS)
    # how long the requests are spread over; sets the gap between requests and the hourly and daily cost
    duration_minutes: Decimal | None = Field(None, gt=0, le=MAX_MINUTES)
    caching: Caching | None = None
    # where the prices came from, echoed back; not used in the maths
    provider: str | None = Field(None, max_length=100)
    model_id: str | None = Field(None, max_length=300)

    @model_validator(mode="after")
    def _check(self) -> EstimateRequest:
        m = self.maximum
        if m and (m.input_tokens < self.average.input_tokens or m.output_tokens < self.average.output_tokens):
            raise ValueError("maximum tokens can't be lower than the average")
        if self.caching and self.caching.ttl_minutes is not None and self.duration_minutes is None:
            raise ValueError("a cache TTL needs the run duration, to count the cache rewrites")
        return self


class Cost(BaseModel):
    input_tokens: int  # per request
    output_tokens: int
    cached_prefix_tokens: float  # per request
    cache_writes: int  # requests that wrote the prefix to the cache
    cache_hits: int  # requests that read it
    input_cost: float  # the part of every prompt that is never cached
    cache_read_cost: float
    cache_write_cost: float
    output_cost: float
    cache_savings: float  # versus no caching; negative when writes cost more than reads save
    per_request: float  # average
    total: float
    total_tokens: int
    per_hour: float | None  # at the same pace, when the duration is known
    per_day: float | None


class EstimateResponse(BaseModel):
    estimate: Cost  # from the average tokens
    worst_case: Cost | None  # from the maximum tokens
    requests: int
    duration_minutes: float | None
    input_price: float
    output_price: float
    caching: Caching | None
    provider: str | None
    model_id: str | None
