"""merge collections with prompts, gpu and external scores

Revision ID: e5a9c3f7b214
Revises: d2b8f6a3e190, 5e8a2c7f1b30
Create Date: 2026-12-28 11:00:00+00:00
"""

from collections.abc import Sequence

revision: str = "e5a9c3f7b214"
down_revision: str | Sequence[str] | None = ("d2b8f6a3e190", "5e8a2c7f1b30")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
