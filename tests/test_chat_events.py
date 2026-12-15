"""Live call/return events behind POST /chat/stream: one sequence check per intent."""

from __future__ import annotations

import json

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from churn_retention_ai_agents.agents import SupervisorAgent
from churn_retention_ai_agents.agents.base import AgentResponse
from churn_retention_ai_agents.agents.retention_advisor_agent import RetentionAdvisorAgent
from churn_retention_ai_agents.api.app import create_app, get_agent_service
from churn_retention_ai_agents.config import load_churn_model_config
from tests.test_agentic_tools import (
    _FakeExplainabilityAgent,
    _FakeLLMRouter,
    _FakeRAGAgent,
    _FakeRetentionAgent,
)

SUP, ORCH = "SupervisorAgent", "RetentionCrewOrchestrator"


class _ProfileAgent:
    def by_customer_id(self, customer_id: str):
        frame = pd.DataFrame(
            {
                "customer_id": [customer_id],
                "first_name": ["Nicole"],
                "last_name": ["Ferrand"],
                "customer_segment": ["PRICE_SENSITIVE"],
                "region": ["PACA"],
                "renewal_days_min": [12],
                "churn_probability": [0.17],
                "price_sensitivity_score": [0.82],
                "recommended_action_type": ["RENEWAL_SAVE_CALL"],
                "recommended_offer": ["Renewal save call - max budget 180.00 EUR"],
                "recommended_channel": ["PHONE"],
                "next_best_step": ["Schedule an outbound call before the next renewal date."],
            }
        )
        return AgentResponse("CustomerProfileAgent", "profile", frame, {"row_count": 1}, "customer_profile")


def _supervisor(**overrides) -> SupervisorAgent:
    config = load_churn_model_config("config/churn_model.yml")
    agents = {
        "customer_profile_agent": _ProfileAgent(),
        "explainability_agent": _FakeExplainabilityAgent(),
        "rag_agent": _FakeRAGAgent(),
        "retention_agent": RetentionAdvisorAgent(config),
        "llm_router": _FakeLLMRouter(),
        "llm_reasoning_agent": None,
    }
    supervisor = SupervisorAgent(config, **(agents | overrides))
    supervisor.retention_crew.llm_reasoning_agent = None
    return supervisor


def _run(question: str, **overrides) -> list[dict]:
    events: list[dict] = []
    _supervisor(**overrides).answer(question, limit=10, emit=events.append)
    return events


def _exchanges(*callees: str, caller: str = ORCH) -> list[tuple[str, str, str]]:
    sequence = []
    for callee in callees:
        sequence += [("call", caller, callee), ("return", callee, caller)]
    return sequence


def _customer_flow(*agents: str) -> list[tuple[str, str, str]]:
    return (
        [("call", "user", SUP)]
        + _exchanges("keyword_router", caller=SUP)
        + [("call", SUP, ORCH)]
        + _exchanges(*agents)
        + [("return", ORCH, SUP), ("return", SUP, "user")]
    )


@pytest.mark.parametrize(
    ("question", "agents"),
    [
        ("Profil de CUST_00002016", ["CustomerProfileAgent"]),
        ("Quel est le risque de churn de CUST_00002016 ?", ["CustomerProfileAgent", "ChurnPredictionAgent"]),
        (
            "Pourquoi CUST_00002016 risque-t-elle de partir ?",
            ["CustomerProfileAgent", "ChurnPredictionAgent", "ExplainabilityAgent"],
        ),
        (
            "Quelle offre proposer à CUST_00002016 ?",
            [
                "CustomerProfileAgent",
                "ChurnPredictionAgent",
                "ExplainabilityAgent",
                "StrategyRAGAgent",
                "RetentionAdvisorAgent",
            ],
        ),
        (
            "Rédige l'email pour CUST_00002016",
            [
                "CustomerProfileAgent",
                "ChurnPredictionAgent",
                "ExplainabilityAgent",
                "StrategyRAGAgent",
                "RetentionAdvisorAgent",
                "EmailDraftingAgent",
            ],
        ),
    ],
    ids=["profile", "prediction", "explanation", "recommendation", "email_draft"],
)
def test_customer_intents_emit_one_call_and_one_return_per_agent(question: str, agents: list[str]) -> None:
    events = _run(question)

    assert [(e["type"], e["from"], e["to"]) for e in events] == _customer_flow(*agents)
    returns = [e for e in events if e["type"] == "return"]
    assert all(e["duration_ms"] >= 0 and e["message"] for e in returns)
    assert all("\n" not in e["message"] for e in events)


def test_recommendation_replies_are_short_french_lines() -> None:
    replies = {e["from"]: e["message"] for e in _run("Quelle offre proposer à CUST_00002016 ?") if e["type"] == "return"}

    assert replies["CustomerProfileAgent"] == "PRICE_SENSITIVE, PACA, renouvellement dans 12 j"
    assert replies["ChurnPredictionAgent"] == "17 %, risque MEDIUM"
    assert replies["RetentionAdvisorAgent"] == "appel de sauvegarde avant renouvellement, budget max 180 €"
    assert replies["StrategyRAGAgent"].startswith("1 documents : Price-Sensitive Customers")


def test_top_clients_goes_straight_from_supervisor_to_advisor_after_llm_fallback() -> None:
    events = _run("Quels clients faut-il traiter en priorite ?", retention_agent=_FakeRetentionAgent())

    assert [(e["type"], e["from"], e["to"]) for e in events] == (
        [("call", "user", SUP)]
        + _exchanges("keyword_router", "LLMRouter", "RetentionAdvisorAgent", caller=SUP)
        + [("return", SUP, "user")]
    )
    assert ORCH not in {e["to"] for e in events}


def test_without_emit_the_answer_is_unchanged() -> None:
    supervisor = _supervisor()
    events: list[dict] = []

    plain = supervisor.answer("Quelle offre proposer à CUST_00002016 ?", limit=10)
    streamed = supervisor.answer("Quelle offre proposer à CUST_00002016 ?", limit=10, emit=events.append)

    assert plain.answer == streamed.answer
    assert [a["agent"] for a in plain.metadata["activity"]] == [a["agent"] for a in streamed.metadata["activity"]]


def test_chat_stream_endpoint_sends_events_then_the_chat_answer() -> None:
    class _Service:
        def chat_stream(self, message: str, limit: int = 5):
            from churn_retention_ai_agents.api.chat_service import AgentAPIService

            service = AgentAPIService.__new__(AgentAPIService)
            service.supervisor = _supervisor()
            return AgentAPIService.chat_stream(service, message, limit)

    app = create_app()
    app.dependency_overrides[get_agent_service] = _Service
    response = TestClient(app).post("/chat/stream", json={"message": "Profil de CUST_00002016", "limit": 5})

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    events = [json.loads(line[len("data: ") :]) for line in response.text.split("\n\n") if line.startswith("data: ")]
    assert [e["type"] for e in events[:2]] == ["call", "call"]
    assert events[-1]["type"] == "answer"
    assert events[-1]["payload"]["business_type"] == "customer_profile"
    assert events[-2] == events[-2] | {"type": "return", "from": SUP, "to": "user"}
