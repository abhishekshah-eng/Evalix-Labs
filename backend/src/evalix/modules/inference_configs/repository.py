from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from evalix.modules.inference_configs.models import InferenceConfig
from evalix.modules.registry.models import Model


class InferenceConfigRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, config_id: uuid.UUID) -> InferenceConfig | None:
        return await self.session.scalar(
            select(InferenceConfig)
            .options(selectinload(InferenceConfig.model))
            .where(InferenceConfig.id == config_id)
        )

    async def latest(self, config_key: str) -> InferenceConfig | None:
        return await self.session.scalar(
            select(InferenceConfig)
            .options(selectinload(InferenceConfig.model))
            .where(InferenceConfig.config_key == config_key)
            .order_by(InferenceConfig.version.desc())
            .limit(1)
        )

    async def versions(self, config_key: str) -> Sequence[InferenceConfig]:
        return (
            await self.session.scalars(
                select(InferenceConfig)
                .options(selectinload(InferenceConfig.model))
                .where(InferenceConfig.config_key == config_key)
                .order_by(InferenceConfig.version.desc())
            )
        ).all()

    async def list_latest(
        self,
        *,
        model_slug: str | None = None,
        provider: str | None = None,
        include_legacy: bool = False,
    ) -> list[tuple[InferenceConfig, int, datetime, uuid.UUID]]:
        """Latest version of every config, with its version count, and v1's creation time and id."""
        ranked = select(
            InferenceConfig.id,
            func.row_number()
            .over(partition_by=InferenceConfig.config_key, order_by=InferenceConfig.version.desc())
            .label("rn"),
            func.count().over(partition_by=InferenceConfig.config_key).label("n"),
            func.min(InferenceConfig.created_at).over(partition_by=InferenceConfig.config_key).label("first"),
            func.first_value(InferenceConfig.id)
            .over(partition_by=InferenceConfig.config_key, order_by=InferenceConfig.version)
            .label("uid"),
        ).subquery()
        stmt = (
            select(InferenceConfig, ranked.c.n, ranked.c.first, ranked.c.uid)
            .join(ranked, (ranked.c.id == InferenceConfig.id) & (ranked.c.rn == 1))
            .outerjoin(Model, Model.id == InferenceConfig.model_id)
            .options(selectinload(InferenceConfig.model))
            .where(InferenceConfig.deleted_at.is_(None))
            .order_by(Model.provider, Model.slug, InferenceConfig.config_key)
        )
        if not include_legacy:
            stmt = stmt.where(or_(InferenceConfig.model_id.is_not(None), InferenceConfig.source != "legacy"))
        if model_slug:
            stmt = stmt.where(Model.slug == model_slug)
        if provider:
            stmt = stmt.where(func.lower(Model.provider) == provider.lower())
        rows = (await self.session.execute(stmt)).all()
        return [(cfg, int(n), first, uid) for cfg, n, first, uid in rows]
