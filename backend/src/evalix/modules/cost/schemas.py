"""Cost estimate request and response."""

from __future__ import annotations

from decimal import Decimal

from pydantic import BaseModel, Field, model_validator

Price = Decimal  # USD per 1M tokens
MAX_PRICE = Decimal(100_000)
MAX_TOKENS = 100_000_000
MAX_REQUESTS = 1_000_000_000_000


class Usage(BaseModel):
    """Tokens in one request."""

    input_tokens: int = Field(0, ge=0, le=MAX_TOKENS)
    output_tokens: int = Field(0, ge=0, le=MAX_TOKENS)


class EstimateRequest(BaseModel):
    input_price: Price = Field(ge=0, le=MAX_PRICE, description="USD per 1M input tokens")
    output_price: Price = Field(ge=0, le=MAX_PRICE, description="USD per 1M output tokens")
    cache_read_price: Price | None = Field(None, ge=0, le=MAX_PRICE, description="USD per 1M cached tokens")
    cache_hit_rate: Decimal = Field(Decimal(0), ge=0, le=1, description="Share of input from cache")
    cache_write_price: Price | None = Field(None, ge=0, le=MAX_PRICE, description="USD per 1M tokens written")
    cache_write_rate: Decimal = Field(Decimal(0), ge=0, le=1, description="Share of input written to cache")
    average: Usage
    maximum: Usage | None = None
    requests: int = Field(1, ge=1, le=MAX_REQUESTS)
    # where the prices came from, echoed back; not used in the maths
    provider: str | None = Field(None, max_length=100)
    model_id: str | None = Field(None, max_length=300)

    @model_validator(mode="after")
    def _max_not_below_average(self) -> EstimateRequest:
        m = self.maximum
        if m and (m.input_tokens < self.average.input_tokens or m.output_tokens < self.average.output_tokens):
            raise ValueError("maximum tokens can't be lower than the average")
        if self.cache_hit_rate > 0 and self.cache_read_price is None:
            raise ValueError("a cache hit rate needs a cached input price")
        if self.cache_write_rate > 0 and self.cache_write_price is None:
            raise ValueError("a cache write rate needs a cache write price")
        if self.cache_hit_rate + self.cache_write_rate > 1:
            raise ValueError("cache reads and writes can't be more than 100% of the input")
        return self


class Cost(BaseModel):
    input_tokens: int
    output_tokens: int
    cached_input_tokens: float  # per request, at the cache hit rate
    input_cost: float  # uncached input
    cached_input_cost: float
    cache_write_tokens: float  # per request, at the cache write rate
    cache_write_cost: float
    output_cost: float
    cache_savings: float  # versus no caching; negative when writes cost more than reads save
    per_request: float
    total: float
    total_tokens: int


class EstimateResponse(BaseModel):
    estimate: Cost  # from the average tokens
    worst_case: Cost | None  # from the maximum tokens
    requests: int
    input_price: float
    output_price: float
    cache_read_price: float | None
    cache_hit_rate: float
    cache_write_price: float | None
    cache_write_rate: float
    provider: str | None
    model_id: str | None
