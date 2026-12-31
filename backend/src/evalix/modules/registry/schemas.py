from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field, field_validator, model_validator

from evalix.core.schemas import ORMModel
from evalix.modules.registry.capabilities import ModelCapabilities, effective_capabilities
from evalix.modules.registry.models import ModelType, Pathway


class ModelCreate(BaseModel):
    slug: str = Field(..., pattern=r"^[a-z0-9][a-z0-9\-_.]{1,98}$")
    display_name: str
    provider: str
    family: str | None = None
    model_type: ModelType = ModelType.PROPRIETARY
    context_window: int | None = None
    input_price_per_mtok: Decimal | None = None
    output_price_per_mtok: Decimal | None = None
    release_date: date | None = None
    description: str = ""
    capabilities: ModelCapabilities = Field(default_factory=ModelCapabilities)

    @field_validator("provider")
    @classmethod
    def _developer_key(cls, v: str) -> str:
        """The developer as one lowercase key ('google'), so 'Google' and 'google' are the same."""
        return v.strip().lower()


class DeploymentCreate(BaseModel):
    model_slug: str
    name: str
    pathway: Pathway = Pathway.API
    adapter: str = "gemini"
    provider_model_id: str
    endpoint_url: str | None = None
    credential_ref: str | None = Field(None, pattern=r"^[A-Z][A-Z0-9_]*$", description="Env var name")
    rate_limit_rpm: int | None = Field(None, ge=1)
    max_concurrency: int = Field(4, ge=1, le=512)
    settings: dict[str, Any] = Field(default_factory=dict)


class DeploymentOut(ORMModel):
    id: uuid.UUID
    model_id: uuid.UUID
    name: str
    pathway: Pathway
    adapter: str
    provider_model_id: str
    endpoint_url: str | None
    credential_ref: str | None
    credential_configured: bool = False
    credential_hint: str | None = None  # '••••abcd' or 'OAuth 7640…'; never more of the secret
    rate_limit_rpm: int | None
    max_concurrency: int
    is_active: bool
    settings: dict[str, Any]
    created_at: datetime


class ModelOut(ORMModel):
    id: uuid.UUID
    slug: str
    display_name: str
    provider: str
    family: str | None
    model_type: ModelType
    context_window: int | None
    input_price_per_mtok: Decimal | None
    output_price_per_mtok: Decimal | None
    release_date: date | None
    description: str
    capabilities: dict[str, Any]
    created_at: datetime

    @model_validator(mode="after")
    def _fill_blank_capabilities(self) -> ModelOut:
        self.capabilities = effective_capabilities(self.capabilities, self.slug).model_dump()
        return self

    deleted_at: datetime | None = None
    deployments: list[DeploymentOut] = []
