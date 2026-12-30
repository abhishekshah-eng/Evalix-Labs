"""Dataset lookups. Imports run through the dataset_imports pipeline."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from evalix.core.errors import InvalidStateError, NotFoundError
from evalix.core.hashing import checksum
from evalix.core.logging import get_logger
from evalix.infra.storage import ObjectStore, get_object_store
from evalix.modules.datasets.models import Dataset, DatasetVersion, DatasetVersionStatus
from evalix.modules.datasets.repository import DatasetRepository

log = get_logger(__name__)


class DatasetService:
    def __init__(self, session: AsyncSession, store: ObjectStore | None = None) -> None:
        self.session = session
        self.repo = DatasetRepository(session)
        self._store = store

    @property
    def store(self) -> ObjectStore:
        if self._store is None:
            self._store = get_object_store()
        return self._store

    # ---- queries -------------------------------------------------------------------------
    async def get_dataset(self, slug: str) -> Dataset:
        ds = await self.repo.get_by_slug(slug)
        if ds is None:
            raise NotFoundError(f"Dataset '{slug}' not found")
        return ds

    async def get_version(self, slug: str, version: int | None = None) -> DatasetVersion:
        ds = await self.get_dataset(slug)
        dv = (
            await self.repo.get_version_by_number(ds.id, version)
            if version is not None
            else await self.repo.latest_ready_version(ds.id)
        )
        if dv is None:
            raise NotFoundError(
                f"Dataset '{slug}' has no {'version ' + str(version) if version else 'ready version'}"
            )
        return dv

    async def assert_ready(self, dv: DatasetVersion) -> None:
        if dv.status != DatasetVersionStatus.READY:
            raise InvalidStateError(f"Dataset version {dv.version} is {dv.status}, not ready")


__all__ = ["DatasetService", "checksum"]
