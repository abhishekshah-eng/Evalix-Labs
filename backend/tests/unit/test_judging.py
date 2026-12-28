"""Reading a judge's reply and turning graded rows into metrics."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from evalix.modules.evaluation.judge_eval import judge_metrics
from evalix.modules.evaluation.judging import parse_json_object, read_verdict
from evalix.modules.evaluation.models import ScoreOutcome

PF = {"type": "pass_fail"}
SCORE = {"type": "score", "min": 0, "max": 100, "pass_at": 100}


def test_json_is_found_plain_fenced_or_inside_text() -> None:
    assert parse_json_object('{"verdict": "pass"}') == {"verdict": "pass"}
    assert parse_json_object('Sure.\n```json\n{"verdict": "fail"}\n```') == {"verdict": "fail"}
    assert parse_json_object('Result: {"score": 3} done') == {"score": 3}
    assert parse_json_object("no json here") is None


def test_pass_fail_verdicts() -> None:
    v = read_verdict('{"reasoning": "ok", "verdict": "PASS"}', PF)
    assert v.correct and v.score == 1.0 and v.reasoning == "ok"
    assert not read_verdict('{"verdict": false}', PF).correct
    with pytest.raises(ValueError, match="pass or fail"):
        read_verdict('{"verdict": "maybe"}', PF)
    with pytest.raises(ValueError, match="no JSON"):
        read_verdict("I think it passes", PF)


def test_scores_use_the_pass_mark_and_keep_fields() -> None:
    v = read_verdict('{"fields": {"lrn": true, "phone": false, "x": "y"}, "score": 50}', SCORE)
    assert v.score == 0.5 and not v.correct and v.fields == {"lrn": True, "phone": False}
    assert read_verdict('{"score": "100"}', SCORE).correct
    with pytest.raises(ValueError, match="outside"):
        read_verdict('{"score": 120}', SCORE)
    with pytest.raises(ValueError, match="numeric"):
        read_verdict('{"score": "high"}', SCORE)


def row(outcome: ScoreOutcome, correct: bool = False, **details: object) -> SimpleNamespace:
    return SimpleNamespace(subset=None, category=None, outcome=outcome, is_correct=correct, details=details)


def test_judge_failures_are_counted_apart_from_wrong_answers() -> None:
    m = judge_metrics(
        [
            row(
                ScoreOutcome.CORRECT,
                True,
                fields={"lrn": True, "phone": True},
                judge_input_tokens=10,
                judge_cost_usd=0.01,
            ),
            row(
                ScoreOutcome.INCORRECT,
                fields={"lrn": True, "phone": False},
                judge_output_tokens=5,
                judge_cost_usd=0.02,
            ),
            row(ScoreOutcome.INVALID, judge_error="timeout"),
            row(ScoreOutcome.INFERENCE_FAILED),
        ]
    )
    assert m["accuracy"] == 0.5  # 1 of the 2 graded rows; the judge failure isn't counted wrong
    assert m["judge"]["calls"] == 3 and m["judge"]["failed"] == 1
    assert m["judge"]["input_tokens"] == 10 and m["judge"]["cost_usd"] == pytest.approx(0.03)
    assert m["by_field"]["lrn"] == {"correct": 2, "total": 2, "accuracy": 1.0}
    assert m["by_field"]["phone"]["accuracy"] == 0.5
    assert m["inference_failed"] == 1
