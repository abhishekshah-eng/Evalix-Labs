"""Cost calculator API."""

from __future__ import annotations

from fastapi import APIRouter

from evalix.modules.cost.schemas import EstimateRequest, EstimateResponse
from evalix.modules.cost.service import estimate

router = APIRouter(prefix="/cost", tags=["cost"])


@router.post("/estimate")
async def cost_estimate(body: EstimateRequest) -> EstimateResponse:
    """What a run of ``requests`` calls costs at the given per-1M-token prices."""
    return estimate(body)
