"""Source tags in the supervisor's answer: stripping, checking against the agents' data, reliability."""

from __future__ import annotations

from churn_retention_ai_agents.agentic.answer_sources import (
    TagStripper,
    reliability,
    strip_tags,
    validate_sources,
)
from churn_retention_ai_agents.agentic.core import ToolOutput
from churn_retention_ai_agents.agentic.specialists import SpecialistResult

TAGGED = (
    'Elle a <src agent="prediction" field="churn_probability">22,1 %</src> de risque, '
    'classée en <src agent="prediction" field="risk_level">risque moyen</src>.'
)
CLEAN = "Elle a 22,1 % de risque, classée en risque moyen."


def _ok(node: str, *outputs: tuple[str, object]) -> SpecialistResult:
    return SpecialistResult(node, "ok", "ok", [], [], [], outputs=[(name, ToolOutput(content, "ok")) for name, content in outputs])


def _failed(node: str, error: str = "timeout") -> SpecialistResult:
    return SpecialistResult(node, "indisponible", "indisponible", [], [], [], error=error)


PREDICTION = _ok("PredictionAgent", ("get_churn_score", {"churn_probability": 0.2206, "risk_level": "MEDIUM"}))


def test_strip_tags_gives_clean_text_and_positions() -> None:
    clean, spans = strip_tags(TAGGED)
    assert clean == CLEAN
    assert [(clean[s.start : s.end], s.agent, s.field) for s in spans] == [
        ("22,1 %", "prediction", "churn_probability"),
        ("risque moyen", "prediction", "risk_level"),
    ]


def test_tags_split_across_deltas_never_leak() -> None:
    stripper = TagStripper()
    pieces = [stripper.feed(char) for char in TAGGED]
    pieces.append(stripper.finish())
    assert all("<" not in piece for piece in pieces)
    assert "".join(pieces) == CLEAN
    assert len(stripper.spans) == 2


def test_plain_less_than_sign_is_kept() -> None:
    assert strip_tags("moins de < 5 % des clients")[0] == "moins de < 5 % des clients"


def test_number_checked_against_the_agent_data() -> None:
    clean, spans = strip_tags(TAGGED)
    sources = validate_sources(clean, spans, [PREDICTION])
    assert sources == [
        {"start": 7, "end": 13, "agent": "PredictionAgent", "field": "churn_probability", "tool": "get_churn_score"},
        {"start": 36, "end": 48, "agent": "PredictionAgent", "field": "risk_level", "tool": "get_churn_score"},
    ]


def test_invented_number_is_dropped() -> None:
    clean, spans = strip_tags('Elle a <src agent="prediction" field="churn_probability">35,0 %</src> de risque.')
    assert validate_sources(clean, spans, [PREDICTION]) == []


def test_unknown_field_is_dropped() -> None:
    clean, spans = strip_tags('Elle est <src agent="prediction" field="loyalty">fidèle</src>.')
    assert validate_sources(clean, spans, [PREDICTION]) == []


def test_source_from_a_failed_agent_is_dropped() -> None:
    clean, spans = strip_tags(TAGGED)
    assert validate_sources(clean, spans, [_failed("PredictionAgent")]) == []


def test_number_inside_a_driver_sentence_matches() -> None:
    explanation = _ok("ExplanationAgent", ("global_drivers", ["price_sensitivity_score: increases_churn_risk (37.3%)"]))
    clean, spans = strip_tags('Le prix pèse <src agent="explanation" field="price_sensitivity_score">37,3 %</src>.')
    assert validate_sources(clean, spans, [explanation])[0]["tool"] == "global_drivers"


def test_global_drivers_are_to_be_checked() -> None:
    rows = reliability([PREDICTION, _ok("ExplanationAgent", ("global_drivers", ["x"]), ("customer_signals", {"loyalty_score": 0.25}))])
    assert [(r["what"], r["status"]) for r in rows] == [
        ("Score de départ", "fiable"),
        ("Facteurs de risque", "a_verifier"),
        ("Signaux du client", "fiable"),
    ]
    assert "modèle en général" in rows[1]["note"]


def test_failed_agent_is_unavailable() -> None:
    rows = reliability([_failed("PredictionAgent")])
    assert rows == [
        {
            "agent": "PredictionAgent",
            "what": "Score de départ",
            "status": "indisponible",
            "tool": "",
            "note": "Pas de réponse dans le délai.",
        }
    ]


def test_retried_agent_counts_once_with_its_last_result() -> None:
    assert [r["status"] for r in reliability([_failed("PredictionAgent"), PREDICTION])] == ["fiable"]
