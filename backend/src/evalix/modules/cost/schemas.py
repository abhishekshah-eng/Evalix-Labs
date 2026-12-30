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
        return self


class Cost(BaseModel):
    input_tokens: int
    output_tokens: int
    input_cost: float
    output_cost: float
    per_request: float
    total: float
    total_tokens: int


class EstimateResponse(BaseModel):
    estimate: Cost  # from the average tokens
    worst_case: Cost | None  # from the maximum tokens
    requests: int
    input_price: float
    output_price: float
    provider: str | None
    model_id: str | None
