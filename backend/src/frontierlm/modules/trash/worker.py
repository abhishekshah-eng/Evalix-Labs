from __future__ import annotations

from frontierlm.core.config import get_settings
from frontierlm.db.session import session_scope
from frontierlm.modules.trash.service import TrashService


async def purge_trash() -> int:
    """Permanently delete items that have been in the Trash longer than the retention period."""
    async with session_scope() as session:
        return await TrashService(session, get_settings().trash_retention_days).purge_expired()
