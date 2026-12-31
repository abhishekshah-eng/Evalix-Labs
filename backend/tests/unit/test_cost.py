from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from evalix.modules.cost.schemas import CompareRequest, EstimateRequest
from evalix.modules.cost.service import compare, estimate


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


CACHE = {"read_price": "0.3", "write_price": "3.75", "prefix_share": "0.6"}


def test_no_ttl_ignores_the_write_overhead() -> None:
    # 2000 input: a 1200-token prefix read at $0.30/M on every request, 800 at $3/M
    e = estimate(_req(caching=CACHE, requests=100)).estimate
    assert (e.cache_writes, e.cache_hits) == (0, 100)
    assert e.cache_read_cost == pytest.approx(1200 * 0.3e-6 * 100)
    assert e.input_cost == pytest.approx(800 * 3e-6 * 100)
    assert e.cache_savings == pytest.approx(1200 * 2.7e-6 * 100)
    assert e.total == pytest.approx(e.input_cost + e.cache_read_cost + e.output_cost)


def test_busy_traffic_writes_the_cache_once() -> None:
    # 100 requests in 60 min: one every 36 s, inside a 5 min TTL that each hit refreshes
    e = estimate(_req(caching={**CACHE, "ttl_minutes": 5}, requests=100, duration_minutes=60)).estimate
    assert (e.cache_writes, e.cache_hits) == (1, 99)
    assert e.cache_write_cost == pytest.approx(1200 * 3.75e-6)
    assert e.cache_read_cost == pytest.approx(1200 * 0.3e-6 * 99)


def test_fixed_ttl_rewrites_every_ttl() -> None:
    caching = {**CACHE, "ttl_minutes": 5, "refresh_on_hit": False}
    e = estimate(_req(caching=caching, requests=100, duration_minutes=60)).estimate
    assert (e.cache_writes, e.cache_hits) == (12, 88)


def test_sparse_traffic_misses_every_time() -> None:
    # one request every 30 min against a 5 min TTL: every request writes, writes cost more than no caching
    e = estimate(_req(caching={**CACHE, "ttl_minutes": 5}, requests=4, duration_minutes=120)).estimate
    assert (e.cache_writes, e.cache_hits) == (4, 0)
    assert e.cache_savings < 0


def test_write_without_a_write_price_costs_the_input_price() -> None:
    caching = {"read_price": "0.3", "prefix_share": "0.6", "ttl_minutes": 5}
    e = estimate(_req(caching=caching, requests=10, duration_minutes=10)).estimate
    assert e.cache_write_cost == pytest.approx(1200 * 3e-6)


def test_hourly_and_daily_cost_from_the_duration() -> None:
    e = estimate(_req(requests=1000, duration_minutes=30)).estimate
    assert e.per_hour == pytest.approx(13.5 * 2)
    assert e.per_day == pytest.approx(13.5 * 48)
    assert estimate(_req()).estimate.per_hour is None


def test_monthly_and_yearly_projection() -> None:
    # 1000 requests a day at $13.50
    e = estimate(_req(requests=1000, duration_minutes=1440)).estimate
    assert e.per_day == pytest.approx(13.5)
    assert e.per_month == pytest.approx(13.5 * 365 / 12)
    assert e.per_year == pytest.approx(13.5 * 365)


def test_ttl_needs_a_duration() -> None:
    with pytest.raises(ValidationError, match="run duration"):
        _req(caching={**CACHE, "ttl_minutes": 5})


def test_prefix_share_above_one_is_refused() -> None:
    with pytest.raises(ValidationError):
        _req(caching={**CACHE, "prefix_share": "1.5"})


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


def _cmp(models: list[dict], **kw) -> CompareRequest:
    base = {"average": {"input_tokens": 1000, "output_tokens": 500}, "requests": 1000}
    return CompareRequest(models=models, **{**base, **kw})


A = {"key": "a", "input_price": "8", "output_price": "40"}
B = {"key": "b", "input_price": "3", "output_price": "15", "cache_read_price": "0.3"}


def test_compare_sorts_cheapest_first_and_matches_single_estimates() -> None:
    r = compare(_cmp([A, B]))
    assert [row.key for row in r.rows] == ["b", "a"] and r.cheapest == "b"
    usage = {"average": {"input_tokens": 1000, "output_tokens": 500}, "requests": 1000}
    single = estimate(EstimateRequest(input_price=8, output_price=40, **usage))
    assert r.rows[1].estimate.total == pytest.approx(single.estimate.total)


def test_compare_caching_uses_each_models_own_cache_price() -> None:
    r = compare(_cmp([A, B], caching={"prefix_share": "0.5"}))
    rows = {row.key: row for row in r.rows}
    assert rows["b"].cached and rows["b"].estimate.cache_read_cost == pytest.approx(500 * 0.3e-6 * 1000)
    assert not rows["a"].cached and rows["a"].estimate.cache_read_cost == 0  # no cache price: billed in full


def test_compare_needs_unique_keys_and_at_most_ten_models() -> None:
    with pytest.raises(ValidationError, match="own key"):
        _cmp([A, A])
    with pytest.raises(ValidationError):
        _cmp([{**A, "key": str(i)} for i in range(11)])
