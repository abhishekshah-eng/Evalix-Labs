"""Sign-in against a real Postgres and Redis. Set TEST_DATABASE_URL to an empty, migrated database."""

from __future__ import annotations

import os

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from frontierlm.core.config import get_settings
from frontierlm.core.errors import ForbiddenError, RateLimitedError, UnauthorizedError, ValidationError
from frontierlm.infra.redis import get_redis
from frontierlm.modules.auth.models import Role
from frontierlm.modules.auth.service import AuthService

URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")


@pytest.fixture
async def svc():
    engine = create_async_engine(URL)  # type: ignore[arg-type]
    async with engine.begin() as conn:
        await conn.execute(text("TRUNCATE users CASCADE"))
    r = get_redis()
    for k in await r.keys("auth:attempts:*test.example*") + await r.keys("auth:attempts:ip:test-*"):
        await r.delete(k)
    get_redis.cache_clear()
    settings = get_settings().model_copy(update={"auth_allowed_domains": ["test.example"]})
    async with async_sessionmaker(engine, expire_on_commit=False)() as s:
        yield AuthService(s, settings)
    await get_redis().aclose()
    get_redis.cache_clear()
    await engine.dispose()


async def test_password_sign_in_and_sign_out(svc: AuthService) -> None:
    user, password = await svc.add_user("Ana@Test.example", "Ana", Role.ADMIN, with_password=True)
    assert password and user.email == "ana@test.example"
    token = await svc.sign_in_password("ana@test.example", password, "test-1", "pytest")
    assert (await svc.user_for_token(token)).id == user.id  # type: ignore[union-attr]
    await svc.sign_out(token)
    assert await svc.user_for_token(token) is None
    with pytest.raises(UnauthorizedError):
        await svc.sign_in_password("ana@test.example", "wrong password!", "test-1", "pytest")
    with pytest.raises(UnauthorizedError):
        await svc.sign_in_password("nobody@test.example", "whatever123", "test-1", "pytest")


async def test_too_many_attempts_are_slowed_down(svc: AuthService) -> None:
    await svc.add_user("bo@test.example", "", Role.MEMBER, with_password=True)
    for _ in range(svc.settings.login_attempts_per_window):
        with pytest.raises(UnauthorizedError):
            await svc.sign_in_password("bo@test.example", "wrong password!", "test-2", "pytest")
    with pytest.raises(RateLimitedError):
        await svc.sign_in_password("bo@test.example", "wrong password!", "test-3", "pytest")


async def test_google_allowlist(svc: AuthService) -> None:
    # Allowed domain: a member account is created on first sign-in.
    token = await svc.sign_in_google("g-1", "new@test.example", "New Person", "pytest")
    u = await svc.user_for_token(token)
    assert u and u.role == Role.MEMBER and u.google_sub == "g-1"
    # A different Google account can't take over that email.
    with pytest.raises(ForbiddenError):
        await svc.sign_in_google("g-2", "new@test.example", "", "pytest")


async def test_only_allowed_domains_sign_in(svc: AuthService) -> None:
    with pytest.raises(ForbiddenError, match=r"Only @test\.example accounts"):
        await svc.sign_in_google("g-3", "stranger@gmail.com", "", "pytest")
    with pytest.raises(ForbiddenError, match=r"Only @test\.example accounts"):
        await svc.sign_in_password("stranger@gmail.com", "whatever-pass", "test-9", "pytest")
    with pytest.raises(ForbiddenError, match=r"Only @test\.example accounts"):
        await svc.add_user("friend@gmail.com", "", Role.MEMBER, with_password=False)


async def test_disabling_someone_signs_them_out(svc: AuthService) -> None:
    admin, _ = await svc.add_user("admin@test.example", "", Role.ADMIN, with_password=True)
    member, pw = await svc.add_user("m@test.example", "", Role.MEMBER, with_password=True)
    token = await svc.sign_in_password("m@test.example", pw, "test-4", "pytest")  # type: ignore[arg-type]
    await svc.update_user(admin, member.id, name=None, role=None, is_active=False)
    assert await svc.user_for_token(token) is None


async def test_last_admin_is_kept(svc: AuthService) -> None:
    admin, _ = await svc.add_user("only@test.example", "", Role.ADMIN, with_password=True)
    with pytest.raises(ValidationError):
        await svc.update_user(admin, admin.id, name=None, role=Role.MEMBER, is_active=None)
    with pytest.raises(ValidationError):
        await svc.remove_user(admin, admin.id)
