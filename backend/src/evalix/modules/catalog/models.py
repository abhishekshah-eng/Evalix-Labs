"""Catalogue tables. One row per (provider, model id); rewritten by each sync, never edited by hand."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import Boolean, Date, DateTime, Float, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from evalix.db.base import Base, UUIDPrimaryKey


class CatalogProvider(Base):
    """A company or platform that serves models (models.dev's id where it has one)."""

    __tablename__ = "catalog_providers"

    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    doc_url: Mapped[str | None] = mapped_column(String(500))
    logo_svg: Mapped[str | None] = mapped_column(Text)  # checked: no scripts or outside references
    models: Mapped[int] = mapped_column(Integer, default=0)


class CatalogModel(UUIDPrimaryKey, Base):
    __tablename__ = "catalog_models"
    __table_args__ = (UniqueConstraint("provider_id", "model_id"),)

    provider_id: Mapped[str] = mapped_column(String(100), index=True)
    model_id: Mapped[str] = mapped_column(String(300))
    name: Mapped[str] = mapped_column(String(300))
    family: Mapped[str | None] = mapped_column(String(200))
    # chat | embedding | image | video | speech | transcription | rerank | other
    kind: Mapped[str] = mapped_column(String(20), index=True)
    input_modalities: Mapped[list[str]] = mapped_column(JSONB, default=list)
    output_modalities: Mapped[list[str]] = mapped_column(JSONB, default=list)
    released: Mapped[date | None] = mapped_column(Date)
    context_window: Mapped[int | None] = mapped_column(Integer)
    max_output: Mapped[int | None] = mapped_column(Integer)
    # USD per 1M tokens, kept as columns for sorting; every other price is in ``prices``
    input_price: Mapped[float | None] = mapped_column(Float)
    output_price: Mapped[float | None] = mapped_column(Float)
    cache_read_price: Mapped[float | None] = mapped_column(Float)
    cache_write_price: Mapped[float | None] = mapped_column(Float)
    prices: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    regions: Mapped[list[str]] = mapped_column(JSONB, default=list)  # region codes or profile scopes
    region_groups: Mapped[list[str]] = mapped_column(JSONB, default=list)  # US, Europe, Global, …
    features: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)  # reasoning, tools, open weights
    deprecated: Mapped[bool] = mapped_column(Boolean, default=False)
    deprecation_date: Mapped[date | None] = mapped_column(Date)
    sources: Mapped[list[str]] = mapped_column(JSONB, default=list)  # models.dev, litellm
    lab: Mapped[str | None] = mapped_column(String(100), index=True)
    canonical_id: Mapped[str | None] = mapped_column(String(300), index=True)
    knowledge: Mapped[str | None] = mapped_column(String(20))
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
