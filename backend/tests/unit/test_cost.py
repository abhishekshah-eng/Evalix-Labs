from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from evalix.modules.cost.schemas import EstimateRequest
from evalix.modules.cost.service import estimate


def _req(**kw) -> EstimateRequest:
    base = {"input_price": "3", "output_price": "15", "average": {"input_tokens": 2000, "output_tokens": 500}}
    return EstimateRequest(**{**base, **kw})


def test_estimate_per_request_and_total() -> None:
    r = estimate(_req(requests=1000))
    assert r.estimate.input_cost == pytest.approx(6.0)  # 2000 × $3/M × 1000
    assert r.estimate.output_cost == pytest.approx(7.5)
    assert r.estimate.per_request == pytest.approx(0.0135)
    assert r.estimate.total == pytest.approx(13.5)
    assert r.estimate.total_tokens == 2_500_000
    assert r.worst_case is None


def test_worst_case_from_maximum_tokens() -> None:
    r = estimate(_req(requests=10, maximum={"input_tokens": 8000, "output_tokens": 4000}))
    assert r.worst_case is not None
    assert r.worst_case.per_request == pytest.approx(0.084)
    assert r.worst_case.total == pytest.approx(0.84)


def test_tiny_prices_do_not_round_to_zero() -> None:
    tiny = {"input_price": "0.0000001", "output_price": "0", "average": {"input_tokens": 1}}
    r = estimate(_req(**tiny))
    assert r.estimate.per_request == pytest.approx(1e-13)


def test_zero_tokens_cost_nothing() -> None:
    assert estimate(_req(average={})).estimate.total == 0


def test_cache_hits_are_billed_at_the_cached_price() -> None:
    # 2000 input tokens, 60% cached at $0.30/M, the rest at $3/M
    r = estimate(_req(cache_read_price="0.3", cache_hit_rate="0.6", requests=100))
    e = r.estimate
    assert e.cached_input_tokens == pytest.approx(1200)
    assert e.input_cost == pytest.approx(800 * 3e-6 * 100)
    assert e.cached_input_cost == pytest.approx(1200 * 0.3e-6 * 100)
    assert e.cache_savings == pytest.approx(1200 * 2.7e-6 * 100)
    assert e.total == pytest.approx(e.input_cost + e.cached_input_cost + e.output_cost)


def test_cache_writes_are_billed_at_the_write_price() -> None:
    # 2000 input: 50% read at $0.30/M, 25% written at $3.75/M, 25% at $3/M
    caching = {"cache_read_price": "0.3", "cache_hit_rate": "0.5", "cache_write_price": "3.75"}
    e = estimate(_req(**caching, cache_write_rate="0.25")).estimate
    assert e.cache_write_tokens == pytest.approx(500)
    assert e.cache_write_cost == pytest.approx(500 * 3.75e-6)
    assert e.input_cost == pytest.approx(500 * 3e-6)
    assert e.cached_input_cost == pytest.approx(1000 * 0.3e-6)
    assert e.cache_savings == pytest.approx(2000 * 3e-6 - (500 * 3e-6 + 1000 * 0.3e-6 + 500 * 3.75e-6))
    assert e.total == pytest.approx(e.input_cost + e.cached_input_cost + e.cache_write_cost + e.output_cost)


def test_writes_without_reads_cost_extra() -> None:
    e = estimate(_req(cache_write_price="3.75", cache_write_rate="1")).estimate
    assert e.cache_savings < 0


def test_reads_and_writes_over_100_percent_are_refused() -> None:
    with pytest.raises(ValidationError, match="more than 100%"):
        _req(cache_read_price="0.3", cache_hit_rate="0.7", cache_write_price="3.75", cache_write_rate="0.4")


def test_write_rate_needs_a_write_price() -> None:
    with pytest.raises(ValidationError, match="cache write price"):
        _req(cache_write_rate="0.2")


def test_no_cache_means_no_savings() -> None:
    e = estimate(_req(cache_read_price="0.3")).estimate
    assert e.cached_input_cost == 0 and e.cache_savings == 0


def test_hit_rate_needs_a_cached_price() -> None:
    with pytest.raises(ValidationError, match="cached input price"):
        _req(cache_hit_rate="0.5")


def test_hit_rate_above_one_is_refused() -> None:
    with pytest.raises(ValidationError):
        _req(cache_read_price="0.3", cache_hit_rate="1.5")


def test_maximum_below_average_is_refused() -> None:
    with pytest.raises(ValidationError, match="lower than the average"):
        _req(maximum={"input_tokens": 100, "output_tokens": 500})


@pytest.mark.parametrize("bad", [{"input_price": "-1"}, {"requests": 0}, {"average": {"input_tokens": -5}}])
def test_negative_or_zero_values_are_refused(bad: dict) -> None:
    with pytest.raises(ValidationError):
        _req(**bad)


def test_prices_are_exact_decimals() -> None:
    assert _req().input_price == Decimal(3)


def test_endpoint() -> None:
    from evalix.main import app
    from evalix.modules.auth.deps import current_user

    app.dependency_overrides[current_user] = lambda: object()
    try:
        body = {
            "input_price": 1.25,
            "output_price": 10,
            "average": {"input_tokens": 1000, "output_tokens": 1000},
            "requests": 4,
            "provider": "openai",
            "model_id": "gpt-x",
        }
        r = TestClient(app).post("/api/v1/cost/estimate", json=body)
        assert r.status_code == 200, r.text
        assert r.json()["estimate"]["total"] == pytest.approx(0.045)
        assert r.json()["model_id"] == "gpt-x"
        assert TestClient(app).post("/api/v1/cost/estimate", json={**body, "requests": 0}).status_code == 422
    finally:
        app.dependency_overrides.clear()
