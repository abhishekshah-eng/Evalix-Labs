"""Sign in with Google: OAuth authorization code flow with PKCE, state and nonce."""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import time
from dataclasses import dataclass
from urllib.parse import urlencode

import httpx

from frontierlm.core.config import Settings
from frontierlm.core.errors import ForbiddenError, UnauthorizedError, ValidationError
from frontierlm.infra.redis import get_redis

STATE_TTL = 600  # seconds to finish signing in at Google


@dataclass
class GoogleProfile:
    sub: str
    email: str
    name: str


def enabled(settings: Settings) -> bool:
    return bool(settings.google_client_id and settings.google_client_secret.get_secret_value())


def redirect_uri(settings: Settings) -> str:
    return settings.public_url.rstrip("/") + "/api/v1/auth/google/callback"


def safe_next(path: str | None) -> str:
    """Only same-site paths, so the redirect after sign-in can't send people elsewhere."""
    if not path or not path.startswith("/") or path.startswith("//") or "\\" in path:
        return "/"
    return path


async def start(settings: Settings, next_path: str | None) -> tuple[str, str]:
    """Returns (Google URL to send the browser to, state to keep in a cookie)."""
    if not enabled(settings):
        raise ValidationError("Google sign-in isn't set up")
    state = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(48)
    nonce = secrets.token_urlsafe(24)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    await get_redis().set(
        f"auth:oauth:{state}",
        json.dumps({"verifier": verifier, "nonce": nonce, "next": safe_next(next_path)}),
        ex=STATE_TTL,
    )
    query = {
        "client_id": settings.google_client_id,
        "redirect_uri": redirect_uri(settings),
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    if len(settings.auth_allowed_domains) == 1:
        # Google then offers only that domain's accounts.
        query["hd"] = settings.auth_allowed_domains[0].lower().lstrip("@")
    return f"{settings.google_auth_url}?{urlencode(query)}", state


def _claims(id_token: str) -> dict:
    try:
        payload = id_token.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    except (IndexError, ValueError) as e:
        raise UnauthorizedError("Google sent an unreadable sign-in token") from e


async def finish(
    settings: Settings, code: str, state: str, cookie_state: str | None
) -> tuple[GoogleProfile, str]:
    """Checks the state, swaps the code for an ID token and verifies it. Returns (profile, next path)."""
    if not cookie_state or not secrets.compare_digest(state, cookie_state):
        raise UnauthorizedError("Sign-in expired or was started in another browser. Try again.")
    raw = await get_redis().getdel(f"auth:oauth:{state}")
    if raw is None:
        raise UnauthorizedError("Sign-in expired. Try again.")
    saved = json.loads(raw)
    async with httpx.AsyncClient(timeout=15) as client:
        res = await client.post(
            settings.google_token_url,
            data={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret.get_secret_value(),
                "redirect_uri": redirect_uri(settings),
                "grant_type": "authorization_code",
                "code_verifier": saved["verifier"],
            },
        )
    if res.status_code != 200:
        raise UnauthorizedError("Google didn't accept the sign-in. Try again.")
    # The ID token comes straight from Google's token endpoint over TLS, so its claims are checked
    # rather than its signature (OpenID Connect Core 3.1.3.7).
    c = _claims(res.json().get("id_token", ""))
    if c.get("iss") not in settings.google_issuers or c.get("aud") != settings.google_client_id:
        raise UnauthorizedError("The sign-in token wasn't meant for Evalix Labs")
    if float(c.get("exp", 0)) < time.time() or c.get("nonce") != saved["nonce"]:
        raise UnauthorizedError("Sign-in expired. Try again.")
    if not c.get("email") or not c.get("email_verified"):
        raise ForbiddenError("Your Google account's email isn't verified")
    return GoogleProfile(sub=str(c["sub"]), email=c["email"], name=c.get("name", "")), saved["next"]
