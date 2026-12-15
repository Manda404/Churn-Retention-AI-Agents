from __future__ import annotations

from churn_retention_ai_agents.agentic.specialists import build_specialists, run_specialist
from tests.agentic_fakes import (
    RECOMMENDATION_3,
    Calls,
    FakeClient,
    FakeRetention,
    make_toolbox,
    reply,
    text,
    tool_use,
)

NODES = {
    "DataAgent", "ProfileAgent", "PredictionAgent", "ExplanationAgent",
    "StrategyAgent", "AdvisorAgent", "EmailAgent", "IndicatorsAgent",
}


def _run(key: str, script: list, toolbox=None, customer_id: str | None = None, events: list | None = None):
    specialists = build_specialists(toolbox or make_toolbox())
    client = FakeClient(script)
    result = run_specialist(
        client, specialists[key], "consigne", customer_id, deadline=float("inf"),
        emit=events.append if events is not None else None,
    )
    return result, client


def _tool_results(client: FakeClient, call_index: int = 1) -> list[dict]:
    return client.calls[call_index]["messages"][-1]["content"]


def test_build_specialists_has_the_eight_nodes() -> None:
    specialists = build_specialists(make_toolbox())
    assert {s.node for s in specialists.values()} == NODES
    assert set(specialists) == {"data", "profile", "prediction", "explanation", "strategy", "advisor", "email", "indicators"}


def test_data_agent_top_at_risk_attaches_table_and_customers() -> None:
    result, _ = _run("data", [reply(tool_use("top_at_risk", {"limit": 3})), reply(text("Voici les 3 clients."))])

    assert result.status == "ok"
    assert result.summary == "Voici les 3 clients."
    assert result.attachments[0].kind == "table"
    assert len(result.attachments[0].data) == 3
    assert result.customers[0] == {"customer_id": "CUST_1", "name": "Pénélope Reynaud"}
    assert result.facts[0]["tool"] == "top_at_risk"


def test_invalid_customer_id_never_queries() -> None:
    calls = Calls()
    result, client = _run(
        "profile", [reply(tool_use("get_profile", {"customer_id": "'; drop"})), reply(text("Identifiant invalide."))],
        toolbox=make_toolbox(calls),
    )
    assert _tool_results(client)[0]["is_error"] is True
    assert calls.log == []
    assert result.facts[0]["summary"] == "identifiant invalide"


def test_unknown_customer_returns_introuvable() -> None:
    result, _ = _run("profile", [reply(tool_use("get_profile", {"customer_id": "CUST_99999999"})), reply(text("Introuvable."))])
    assert result.facts[0]["summary"] == "client introuvable"
    assert result.status == "ok"
    assert result.attachments == []


def test_limits_are_clamped() -> None:
    calls = Calls()
    _run("data", [reply(tool_use("top_at_risk", {"limit": 500})), reply(text("ok"))], toolbox=make_toolbox(calls))
    assert calls.log == [("top_churn_risk", (), {"limit": 50})]


def test_prediction_summary_carries_the_tool_score() -> None:
    result, _ = _run("prediction", [reply(tool_use("get_churn_score", {"customer_id": "CUST_3"})), reply(text(""))])
    assert result.facts[0]["summary"] == "score de churn 22,1 % (risque MEDIUM)"
    assert result.summary == "score de churn 22,1 % (risque MEDIUM)"  # empty Claude text falls back on the facts


def test_advisor_falls_back_to_the_queue_row() -> None:
    calls = Calls()
    queue_row = {"customer_id": "CUST_3", "recommended_action_type": "SERVICE_RECOVERY_CALL", "recommended_channel": "PHONE"}
    toolbox = make_toolbox(calls, retention=FakeRetention(calls, None, queue_row))
    _, client = _run("advisor", [reply(tool_use("get_recommendation", {"customer_id": "CUST_3"})), reply(text("ok"))], toolbox)
    content = _tool_results(client)[0]["content"]
    assert "SERVICE_RECOVERY_CALL" in content
    assert "file de priorité" in content


def test_email_agent_saves_claude_text_with_tool_fields() -> None:
    script = [
        reply(tool_use("get_recommendation", {"customer_id": "CUST_3"})),
        reply(tool_use("save_draft", {"customer_id": "CUST_3", "subject": "Votre contrat", "body": "Bonjour Aurélie Chauveau,"})),
        reply(text("Brouillon prêt.")),
    ]
    result, _ = _run("email", script)
    draft = result.attachments[0]
    assert draft.kind == "email_draft"
    assert draft.data["subject"] == "Votre contrat"
    assert draft.data["body"] == "Bonjour Aurélie Chauveau,"
    assert draft.data["channel"] == "EMAIL"
    assert draft.data["requires_human_approval"] is True


def test_email_agent_without_detailed_recommendation_uses_queue_channel() -> None:
    calls = Calls()
    toolbox = make_toolbox(calls, retention=FakeRetention(calls, None, {"customer_id": "CUST_3", "recommended_channel": "PHONE"}))
    script = [reply(tool_use("save_draft", {"customer_id": "CUST_3", "subject": "S", "body": "B"})), reply(text("ok"))]
    result, _ = _run("email", script, toolbox)
    assert result.attachments[0].data["channel"] == "PHONE"
    assert result.attachments[0].data["requires_human_approval"] is True


def test_email_agent_refuses_rejected_recommendation() -> None:
    calls = Calls()
    toolbox = make_toolbox(calls, retention=FakeRetention(calls, RECOMMENDATION_3 | {"human_review_status": "REJECTED"}))
    script = [reply(tool_use("save_draft", {"customer_id": "CUST_3", "subject": "S", "body": "B"})), reply(text("Refusé."))]
    result, client = _run("email", script, toolbox)
    assert _tool_results(client)[0]["is_error"] is True
    assert result.attachments == []


def test_chart_rejects_unknown_column() -> None:
    script = [reply(tool_use("chart", {"name": "churn_by_segment", "x": "nope", "y": "clients"})), reply(text("ok"))]
    result, client = _run("indicators", script)
    assert _tool_results(client)[0]["is_error"] is True
    assert result.attachments == []


def test_chart_attaches_rows_and_axes() -> None:
    script = [reply(tool_use("chart", {"name": "churn_by_segment", "x": "customer_segment", "y": "value_at_risk"})), reply(text("ok"))]
    result, _ = _run("indicators", script)
    chart = result.attachments[0]
    assert chart.kind == "chart"
    assert (chart.data["x"], chart.data["y"]) == ("customer_segment", "value_at_risk")
    assert chart.data["rows"][0]["value_at_risk"] == 242282.32


def test_strategy_attaches_sources() -> None:
    result, _ = _run("strategy", [reply(tool_use("search_strategies", {"query": "prix"})), reply(text("ok"))])
    assert result.attachments[0].kind == "sources"
    assert result.attachments[0].data == [{"title": "Clients sensibles au prix", "source": "prix.md"}]


def test_specialist_unavailable_when_claude_fails() -> None:
    result, _ = _run("data", [RuntimeError("down")])
    assert result.status == "indisponible"
    assert result.summary.startswith("indisponible")


def test_instruction_and_customer_reach_claude() -> None:
    _, client = _run("profile", [reply(text("ok"))], customer_id="CUST_3")
    assert client.calls[0]["messages"][0]["content"] == "Consigne du superviseur : consigne\nClient concerné : CUST_3"
