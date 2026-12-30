from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from evalix.db.session import get_session
from evalix.modules.external_scores.matching import auto_match
from evalix.modules.registry import providers
from evalix.modules.registry.pricing import PricesOut, PricesUpdate, set_prices
from evalix.modules.registry.schemas import (
    DeploymentCreate,
    DeploymentOut,
    ModelCreate,
    ModelOut,
)
from evalix.modules.registry.service import RegistryService, deployment_out, model_out

router = APIRouter(tags=["registry"])


@router.get("/models", response_model=list[ModelOut])
async def list_models(session: AsyncSession = Depends(get_session)):
    return [model_out(m) for m in await RegistryService(session).list_models()]


@router.post("/models", response_model=ModelOut, status_code=status.HTTP_201_CREATED)
async def create_model(body: ModelCreate, session: AsyncSession = Depends(get_session)):
    model = await RegistryService(session).create_model(body)
    await auto_match(session)  # bring in published results under an exactly matching name
    return model_out(await RegistryService(session).get_model(model.slug))


@router.get("/models/{slug}", response_model=ModelOut)
async def get_model(slug: str, session: AsyncSession = Depends(get_session)):
    return model_out(await RegistryService(session).get_model(slug))


@router.put("/models/{slug}/prices", response_model=PricesOut)
async def update_prices(slug: str, body: PricesUpdate, session: AsyncSession = Depends(get_session)):
    """Set a model's prices. With backfill, past calls without a cost get one from their stored tokens."""
    model = await RegistryService(session).get_model(slug)
    return await set_prices(session, model, body)


@router.get("/deployments", response_model=list[DeploymentOut])
async def list_deployments(session: AsyncSession = Depends(get_session)):
    return [deployment_out(d) for d in await RegistryService(session).list_deployments()]


@router.post("/deployments", response_model=DeploymentOut, status_code=status.HTTP_201_CREATED)
async def create_deployment(body: DeploymentCreate, session: AsyncSession = Depends(get_session)):
    return deployment_out(await RegistryService(session).create_deployment(body))


# ---- provider integrations ("Add model") -------------------------------------------------------
@router.get("/providers")
async def list_providers() -> list[dict[str, Any]]:
    """Providers a model can be added from, with the fields each one needs."""
    return providers.catalog()


@router.post("/providers/test")
async def test_connection(body: providers.Connection) -> dict[str, Any]:
    """Send one tiny request with these (unsaved) settings and report how it went."""
    return await providers.test_connection(body)


@router.post("/providers/models")
async def provider_models(body: providers.Connection) -> list[dict[str, Any]]:
    """Models this API key can use (POST, so the key never appears in a URL)."""
    return await providers.list_models(body)


@router.get("/providers/{provider}/directory")
async def provider_directory(
    provider: str, session: AsyncSession = Depends(get_session)
) -> list[dict[str, Any]]:
    """Every known model of a provider, for when its own list can't be loaded (any region)."""
    return await providers.directory(session, provider)


@router.post("/integrations", response_model=ModelOut, status_code=status.HTTP_201_CREATED)
async def create_integration(body: providers.IntegrationCreate, session: AsyncSession = Depends(get_session)):
    """Save a model with its connection; a typed API key is stored encrypted."""
    model = await providers.create_integration(session, body)
    await auto_match(session)  # bring in published results under an exactly matching name
    return model_out(await RegistryService(session).get_model(model.slug))
