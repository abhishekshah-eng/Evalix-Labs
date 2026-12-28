from __future__ import annotations

import base64
import json

import pytest
from fastapi.testclient import TestClient

from frontierlm.core.errors import ValidationError
from frontierlm.modules.auth import google
from frontierlm.modules.auth.passwords import generate_password, hash_password, verify_password
from frontierlm.modules.auth.service import normalize_email


def test_password_round_trip_and_salting() -> None:
    a, b = hash_password("correct horse battery"), hash_password("correct horse battery")
    assert a != b and a.startswith("scrypt$")
    assert verify_password("correct horse battery", a)
    assert not verify_password("correct horse batterY", a)
    assert not verify_password("anything", None)
    assert not verify_password("anything", "not-a-hash")


def test_short_passwords_are_refused() -> None:
    with pytest.raises(ValidationError):
        hash_password("short")


def test_generated_passwords_are_long_and_unique() -> None:
    ps = {generate_password() for _ in range(20)}
    assert len(ps) == 20 and all(len(p) >= 16 for p in ps)


def test_email_normalisation() -> None:
    assert normalize_email("  Ana@Example.COM ") == "ana@example.com"
    for bad in ("", "no-at", "@x.com", "a@"):
        with pytest.raises(ValidationError):
            normalize_email(bad)


@pytest.mark.parametrize(
    ("given", "expected"),
    [
        (None, "/"),
        ("/models?x=1", "/models?x=1"),
        ("https://evil.example", "/"),
        ("//evil.example", "/"),
        ("/\\evil.example", "/"),
    ],
)
def test_redirect_after_sign_in_stays_on_site(given: str | None, expected: str) -> None:
    assert google.safe_next(given) == expected


def test_id_token_claims_are_decoded() -> None:
    body = base64.urlsafe_b64encode(json.dumps({"sub": "1", "email": "a@b.c"}).encode()).rstrip(b"=").decode()
    assert google._claims(f"h.{body}.sig")["email"] == "a@b.c"


def test_api_needs_a_signed_in_user() -> None:
    from frontierlm.main import app

    client = TestClient(app)
    assert client.get("/api/v1/models").status_code == 401
    assert client.get("/api/v1/trash").status_code == 401
    assert client.get("/api/v1/auth/config").status_code == 200


def test_changes_from_other_sites_are_refused() -> None:
    from frontierlm.main import app

    client = TestClient(app)
    r = client.post("/api/v1/auth/logout", headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
