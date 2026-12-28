"""Who can sign in, and the sessions that keep them signed in."""

from __future__ import annotations

import hashlib
import secrets
import uuid
from collections.abc import Sequence
from datetime import timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from frontierlm.core.config import Settings
from frontierlm.core.errors import (
    ConflictError,
    ForbiddenError,
    NotFoundError,
    RateLimitedError,
    UnauthorizedError,
    ValidationError,
)
from frontierlm.core.logging import get_logger
from frontierlm.core.time import utcnow
from frontierlm.infra.redis import get_redis
from frontierlm.modules.auth.models import Role, User, UserSession
from frontierlm.modules.auth.passwords import generate_password, hash_password, verify_password

log = get_logger(__name__)

NOT_ALLOWED = "This account isn't allowed to sign in. Ask an admin to add you."
# Refresh last_seen_at at most this often, so most requests don't write.
_SEEN_EVERY = timedelta(minutes=5)


def normalize_email(email: str) -> str:
    e = email.strip().lower()
    if "@" not in e or e.startswith("@") or e.endswith("@") or len(e) > 320:
        raise ValidationError("Enter a valid email address")
    return e


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class AuthService:
    def __init__(self, session: AsyncSession, settings: Settings) -> None:
        self.session = session
        self.settings = settings

    # ---- sessions -------------------------------------------------------------------------
    async def _start_session(self, user: User, user_agent: str) -> str:
        await self.session.flush()  # a user created just now gets its id here
        token = secrets.token_urlsafe(32)
        now = utcnow()
        self.session.add(
            UserSession(
                token_hash=hash_token(token),
                user_id=user.id,
                expires_at=now + timedelta(days=self.settings.session_days),
                last_seen_at=now,
                user_agent=user_agent[:300],
            )
        )
        user.last_login_at = now
        await self.session.commit()
        log.info("auth.signed_in", user_id=str(user.id))
        return token

    async def user_for_token(self, token: str | None) -> User | None:
        if not token:
            return None
        s = await self.session.scalar(select(UserSession).where(UserSession.token_hash == hash_token(token)))
        now = utcnow()
        if s is None or s.expires_at <= now or not s.user.is_active:
            return None
        if s.last_seen_at is None or now - s.last_seen_at > _SEEN_EVERY:
            s.last_seen_at = now
            await self.session.commit()
        return s.user

    async def sign_out(self, token: str | None) -> None:
        if token:
            await self.session.execute(delete(UserSession).where(UserSession.token_hash == hash_token(token)))
            await self.session.commit()

    async def _end_all_sessions(self, user_id: uuid.UUID) -> None:
        await self.session.execute(delete(UserSession).where(UserSession.user_id == user_id))

    # ---- email and password ---------------------------------------------------------------
    async def _check_rate(self, key: str) -> None:
        r = get_redis()
        k = f"auth:attempts:{key}"
        n = await r.incr(k)
        if n == 1:
            await r.expire(k, self.settings.login_window_seconds)
        if n > self.settings.login_attempts_per_window:
            raise RateLimitedError("Too many sign-in attempts. Wait a few minutes and try again.")

    @property
    def domains(self) -> set[str]:
        return {d.lower().lstrip("@") for d in self.settings.auth_allowed_domains}

    def check_domain(self, email: str) -> None:
        """With AUTH_ALLOWED_DOMAINS set, only those domains can sign in or be added."""
        if self.domains and email.rsplit("@", 1)[-1] not in self.domains:
            allowed = " or ".join(f"@{d}" for d in sorted(self.domains))
            raise ForbiddenError(f"Only {allowed} accounts can sign in to Evalix Labs.")

    async def sign_in_password(self, email: str, password: str, ip: str, user_agent: str) -> str:
        e = normalize_email(email)
        self.check_domain(e)
        await self._check_rate(f"email:{e}")
        await self._check_rate(f"ip:{ip}")
        user = await self.session.scalar(select(User).where(User.email == e))
        # Same message whether the email exists or not, so it can't be used to probe accounts.
        if user is None or not user.is_active or not verify_password(password, user.password_hash):
            raise UnauthorizedError("Wrong email or password")
        return await self._start_session(user, user_agent)

    async def change_password(self, user: User, current: str, new: str) -> None:
        if user.password_hash and not verify_password(current, user.password_hash):
            raise UnauthorizedError("Your current password is wrong")
        user.password_hash = hash_password(new)
        await self.session.commit()

    # ---- Google -----------------------------------------------------------------------------
    async def sign_in_google(self, sub: str, email: str, name: str, user_agent: str) -> str:
        e = normalize_email(email)
        self.check_domain(e)
        user = await self.session.scalar(select(User).where(User.google_sub == sub))
        if user is None:
            user = await self.session.scalar(select(User).where(User.email == e))
            if user is not None and user.google_sub and user.google_sub != sub:
                raise ForbiddenError(NOT_ALLOWED)
        if user is None:
            domain = e.rsplit("@", 1)[1]
            if domain not in self.domains:
                log.info("auth.google_refused", domain=domain)
                raise ForbiddenError(NOT_ALLOWED)
            user = User(email=e, name=name, role=Role.MEMBER, is_active=True)
            self.session.add(user)
        if not user.is_active:
            raise ForbiddenError(NOT_ALLOWED)
        user.google_sub = sub
        if not user.name:
            user.name = name
        return await self._start_session(user, user_agent)

    # ---- managing people (admins) ---------------------------------------------------------
    async def list_users(self) -> Sequence[User]:
        return (await self.session.scalars(select(User).order_by(User.created_at))).all()

    async def add_user(
        self, email: str, name: str, role: Role, with_password: bool
    ) -> tuple[User, str | None]:
        e = normalize_email(email)
        self.check_domain(e)
        if await self.session.scalar(select(User).where(User.email == e)):
            raise ConflictError(f"{e} can already sign in")
        password = generate_password() if with_password else None
        user = User(
            email=e, name=name.strip(), role=role, password_hash=hash_password(password) if password else None
        )
        self.session.add(user)
        await self.session.commit()
        log.info("auth.user_added", user_id=str(user.id), role=role.value)
        return user, password

    async def _get(self, user_id: uuid.UUID) -> User:
        user = await self.session.get(User, user_id)
        if user is None:
            raise NotFoundError("User not found")
        return user

    async def _admins_left(self, excluding: uuid.UUID) -> int:
        return (
            await self.session.scalar(
                select(func.count()).where(
                    User.role == Role.ADMIN, User.is_active.is_(True), User.id != excluding
                )
            )
        ) or 0

    async def update_user(
        self, actor: User, user_id: uuid.UUID, *, name: str | None, role: Role | None, is_active: bool | None
    ) -> User:
        user = await self._get(user_id)
        losing_admin = (role is not None and role != Role.ADMIN) or is_active is False
        if user.role == Role.ADMIN and losing_admin and not await self._admins_left(user.id):
            raise ValidationError("Keep at least one active admin")
        if name is not None:
            user.name = name.strip()
        if role is not None:
            user.role = role
        if is_active is not None:
            user.is_active = is_active
            if not is_active:
                await self._end_all_sessions(user.id)
        await self.session.commit()
        log.info("auth.user_updated", user_id=str(user.id), by=str(actor.id))
        return user

    async def reset_password(self, user_id: uuid.UUID) -> str:
        user = await self._get(user_id)
        password = generate_password()
        user.password_hash = hash_password(password)
        await self._end_all_sessions(user.id)
        await self.session.commit()
        return password

    async def remove_user(self, actor: User, user_id: uuid.UUID) -> None:
        user = await self._get(user_id)
        if user.id == actor.id:
            raise ValidationError("You can't remove yourself")
        if user.role == Role.ADMIN and not await self._admins_left(user.id):
            raise ValidationError("Keep at least one active admin")
        await self.session.delete(user)
        await self.session.commit()
