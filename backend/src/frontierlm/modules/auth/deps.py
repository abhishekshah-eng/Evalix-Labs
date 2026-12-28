from __future__ import annotations

from urllib.parse import urlsplit

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from frontierlm.core.config import get_settings
from frontierlm.core.errors import ForbiddenError, UnauthorizedError
from frontierlm.db.session import get_session
from frontierlm.modules.auth.models import Role, User
from frontierlm.modules.auth.service import AuthService

SESSION_COOKIE = "fl_session"
STATE_COOKIE = "fl_oauth_state"
_SAFE = {"GET", "HEAD", "OPTIONS"}


def _origin(url: str) -> str:
    p = urlsplit(url)
    return f"{p.scheme}://{p.netloc}".lower()


def check_origin(request: Request) -> None:
    """Refuse changes sent by other sites. Browsers always send Origin on such requests."""
    if request.method in _SAFE:
        return
    origin = request.headers.get("origin")
    if origin is None:
        return
    s = get_settings()
    allowed = {_origin(s.public_url), *(_origin(o) for o in s.cors_origins)}
    if _origin(origin) not in allowed:
        raise ForbiddenError("Request came from another site")


async def current_user(request: Request, session: AsyncSession = Depends(get_session)) -> User:
    check_origin(request)
    user = await AuthService(session, get_settings()).user_for_token(request.cookies.get(SESSION_COOKIE))
    if user is None:
        raise UnauthorizedError("Sign in to continue")
    request.state.user = user
    return user


async def admin_user(user: User = Depends(current_user)) -> User:
    if user.role != Role.ADMIN:
        raise ForbiddenError("Only admins can do this")
    return user
