"""Cost calculator API."""

from __future__ import annotations

from fastapi import APIRouter

from evalix.modules.cost.schemas import CompareRequest, CompareResponse, EstimateRequest, EstimateResponse
from evalix.modules.cost.service import compare, estimate

router = APIRouter(prefix="/cost", tags=["cost"])


@router.post("/estimate")
async def cost_estimate(body: EstimateRequest) -> EstimateResponse:
    """What a run of ``requests`` calls costs at the given per-1M-token prices."""
    return estimate(body)


@router.post("/compare")
async def cost_compare(body: CompareRequest) -> CompareResponse:
    """The same usage priced for several models, cheapest first."""
    return compare(body)
