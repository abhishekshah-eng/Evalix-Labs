from __future__ import annotations

import uuid
from datetime import datetime
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from frontierlm.core.config import get_settings
from frontierlm.core.errors import DomainError
from frontierlm.db.session import get_session
from frontierlm.modules.auth import google
from frontierlm.modules.auth.deps import SESSION_COOKIE, STATE_COOKIE, admin_user, check_origin, current_user
from frontierlm.modules.auth.models import Role, User
from frontierlm.modules.auth.service import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])


class UserOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    email: str
    name: str
    role: Role
    is_active: bool
    has_password: bool
    has_google: bool
    created_at: datetime
    last_login_at: datetime | None

    @classmethod
    def of(cls, u: User) -> UserOut:
        return cls(
            id=u.id,
            email=u.email,
            name=u.name,
            role=u.role,
            is_active=u.is_active,
            has_password=bool(u.password_hash),
            has_google=bool(u.google_sub),
            created_at=u.created_at,
            last_login_at=u.last_login_at,
        )


class AuthConfigOut(BaseModel):
    google: bool
    password: bool = True
    domains: list[str] = []  # only these email domains can sign in (empty: any added person)


class SignIn(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=256)


class PasswordChange(BaseModel):
    current: str = Field("", max_length=256)
    new: str = Field(min_length=1, max_length=256)


class UserCreate(BaseModel):
    email: str = Field(max_length=320)
    name: str = Field("", max_length=200)
    role: Role = Role.MEMBER
    with_password: bool = True


class UserPatch(BaseModel):
    name: str | None = Field(None, max_length=200)
    role: Role | None = None
    is_active: bool | None = None


class UserWithPassword(BaseModel):
    user: UserOut
    password: str | None = None  # shown once


class PasswordOut(BaseModel):
    password: str  # shown once


def _svc(session: AsyncSession) -> AuthService:
    return AuthService(session, get_settings())


def _set_session(response: Response, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=get_settings().session_days * 86400,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/",
    )


def _ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    return (fwd.split(",")[0].strip() if fwd else None) or (
        request.client.host if request.client else "unknown"
    )


@router.get("/config", response_model=AuthConfigOut)
async def auth_config():
    settings = get_settings()
    domains = sorted({d.lower().lstrip("@") for d in settings.auth_allowed_domains})
    return AuthConfigOut(google=google.enabled(settings), domains=domains)


@router.post("/login", response_model=UserOut)
async def login(
    body: SignIn, request: Request, response: Response, session: AsyncSession = Depends(get_session)
):
    check_origin(request)
    svc = _svc(session)
    token = await svc.sign_in_password(
        body.email, body.password, _ip(request), request.headers.get("user-agent", "")
    )
    _set_session(response, token)
    user = await svc.user_for_token(token)
    return UserOut.of(user)  # type: ignore[arg-type]


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(request: Request, response: Response, session: AsyncSession = Depends(get_session)):
    check_origin(request)
    await _svc(session).sign_out(request.cookies.get(SESSION_COOKIE))
    response.delete_cookie(SESSION_COOKIE, path="/")


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(current_user)):
    return UserOut.of(user)


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    body: PasswordChange, user: User = Depends(current_user), session: AsyncSession = Depends(get_session)
):
    await _svc(session).change_password(user, body.current, body.new)


@router.get("/google/start")
async def google_start(next: str | None = Query(None)):
    if not google.enabled(get_settings()):
        msg = "Google sign-in isn't set up yet. Use your email and password for now."
        return RedirectResponse(f"/login?error={quote(msg)}", status_code=status.HTTP_302_FOUND)
    url, state = await google.start(get_settings(), next)
    res = RedirectResponse(url, status_code=status.HTTP_302_FOUND)
    res.set_cookie(
        STATE_COOKIE, state, max_age=google.STATE_TTL, httponly=True, secure=True, samesite="lax", path="/"
    )
    return res


@router.get("/google/callback")
async def google_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    session: AsyncSession = Depends(get_session),
):
    # Failures go back to the sign-in page with a short message instead of a JSON error page.
    def back(message: str) -> RedirectResponse:
        res = RedirectResponse(f"/login?error={quote(message)}", status_code=status.HTTP_302_FOUND)
        res.delete_cookie(STATE_COOKIE, path="/")
        return res

    if error or not code or not state:
        return back("Google sign-in was cancelled")
    try:
        profile, next_path = await google.finish(
            get_settings(), code, state, request.cookies.get(STATE_COOKIE)
        )
        token = await _svc(session).sign_in_google(
            profile.sub, profile.email, profile.name, request.headers.get("user-agent", "")
        )
    except DomainError as e:
        return back(str(e))
    res = RedirectResponse(next_path, status_code=status.HTTP_302_FOUND)
    res.delete_cookie(STATE_COOKIE, path="/")
    _set_session(res, token)
    return res


# ---- people (admins only) -----------------------------------------------------------------
@router.get("/users", response_model=list[UserOut])
async def list_users(_: User = Depends(admin_user), session: AsyncSession = Depends(get_session)):
    return [UserOut.of(u) for u in await _svc(session).list_users()]


@router.post("/users", response_model=UserWithPassword, status_code=status.HTTP_201_CREATED)
async def add_user(
    body: UserCreate, _: User = Depends(admin_user), session: AsyncSession = Depends(get_session)
):
    user, password = await _svc(session).add_user(body.email, body.name, body.role, body.with_password)
    return UserWithPassword(user=UserOut.of(user), password=password)


@router.patch("/users/{user_id}", response_model=UserOut)
async def update_user(
    user_id: uuid.UUID,
    body: UserPatch,
    actor: User = Depends(admin_user),
    session: AsyncSession = Depends(get_session),
):
    u = await _svc(session).update_user(
        actor, user_id, name=body.name, role=body.role, is_active=body.is_active
    )
    return UserOut.of(u)


@router.post("/users/{user_id}/password", response_model=PasswordOut)
async def reset_password(
    user_id: uuid.UUID, _: User = Depends(admin_user), session: AsyncSession = Depends(get_session)
):
    return PasswordOut(password=await _svc(session).reset_password(user_id))


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_user(
    user_id: uuid.UUID, actor: User = Depends(admin_user), session: AsyncSession = Depends(get_session)
):
    await _svc(session).remove_user(actor, user_id)
