from __future__ import annotations

from churn_retention_ai_agents.agentic.conversation import ConversationStore


def test_store_creates_new_conversation_for_unknown_id() -> None:
    conversation = ConversationStore().get("inconnu")
    assert conversation.id != "inconnu"
    assert len(conversation.id) == 32


def test_store_returns_same_conversation() -> None:
    store = ConversationStore()
    first = store.get(None)
    assert store.get(first.id) is first


def test_history_keeps_last_20_exchanges() -> None:
    conversation = ConversationStore().get(None)
    for i in range(25):
        conversation.remember(f"q{i}", f"r{i}")
    assert len(conversation.history) == 40
    assert conversation.history[0] == {"role": "user", "content": "q5"}
    assert conversation.history[-1] == {"role": "assistant", "content": "r24"}


# --- Supervisor ---------------------------------------------------------------------------------

import pytest  # noqa: E402

from churn_retention_ai_agents.agentic.specialists import build_specialists  # noqa: E402
from churn_retention_ai_agents.agentic.supervisor import ClaudeUnavailable, Supervisor  # noqa: E402
from tests.agentic_fakes import (  # noqa: E402
    Calls,
    FakeClient,
    FakeRetention,
    make_toolbox,
    ranking_frame,
    reply,
    text,
    tool_use,
)

SUP = "SupervisorAgent"

TOP_TEN = [
    reply(tool_use("ask_data", {"instruction": "Les 10 clients les plus à risque"})),
    reply(tool_use("top_at_risk", {"limit": 10})),
    reply(text("Voici les 10 clients.")),
    reply(text("Voici les 10 clients les plus à risque de départ.")),
]

THIRD = [
    reply(
        tool_use("note_understanding", {"text": "la troisième = Aurélie Chauveau (CUST_3)", "customer_id": "CUST_3", "name": "Aurélie Chauveau"}),
        tool_use("ask_explanation", {"instruction": "Pourquoi risque-t-elle de partir ?", "customer_id": "CUST_3"}),
    ),
    reply(tool_use("customer_signals", {"customer_id": "CUST_3"})),
    reply(text("Sensibilité au prix élevée.")),
    reply(text("Aurélie Chauveau est très sensible au prix.")),
]


def _supervisor(script: list, toolbox=None, **kw) -> tuple[Supervisor, FakeClient]:
    client = FakeClient(script)
    return Supervisor(client, build_specialists(toolbox or make_toolbox()), **kw), client


def _flow(events: list[dict]) -> list[tuple[str, str, str]]:
    return [(e["type"], e["from"], e["to"]) for e in events if e["type"] in {"call", "return"}]


def test_top_ten_then_third_is_resolved_from_state() -> None:
    supervisor, client = _supervisor(TOP_TEN + THIRD)
    conversation = ConversationStore().get(None)

    first = supervisor.answer(conversation, "Les 10 clients les plus à risque")
    assert len(conversation.state.last_list) == 10
    assert conversation.state.last_list[2] == {"rank": 3, "customer_id": "CUST_3", "name": "Aurélie Chauveau"}
    assert first.answer == "Voici les 10 clients les plus à risque de départ."

    events: list[dict] = []
    second = supervisor.answer(conversation, "Pourquoi la troisième risque de partir ?", emit=events.append)
    turn_two_first_call = client.calls[4]
    last_user = turn_two_first_call["messages"][-1]["content"]
    assert "<etat_conversation>" in last_user and "CUST_3" in last_user
    assert last_user.endswith("Pourquoi la troisième risque de partir ?")
    assert second.resolved == "la troisième = Aurélie Chauveau (CUST_3)"
    assert {"type": "resolved", "text": second.resolved} in events
    assert second.state["current"] == {"customer_id": "CUST_3", "name": "Aurélie Chauveau"}
    assert second.agents_used == ["ExplanationAgent"]


def test_events_follow_the_real_delegations() -> None:
    supervisor, _ = _supervisor(TOP_TEN)
    events: list[dict] = []
    supervisor.answer(ConversationStore().get(None), "Les 10 clients les plus à risque", emit=events.append)

    assert _flow(events) == [
        ("call", "user", SUP), ("call", SUP, "DataAgent"), ("return", "DataAgent", SUP), ("return", SUP, "user"),
    ]
    types = [e["type"] for e in events]
    assert types.index("tool") > types.index("call") and events[types.index("tool")]["agent"] == "DataAgent"


def test_attachments_are_tool_data_unchanged() -> None:
    supervisor, _ = _supervisor(TOP_TEN[:3] + [reply(text("Le premier est Jean Dupont à 99 %."))])
    result = supervisor.answer(ConversationStore().get(None), "top 10")
    expected = ranking_frame(10).to_dict(orient="records")
    assert result.attachments[0].kind == "table"
    assert result.attachments[0].data == expected


def test_delegation_cap() -> None:
    ask = lambda: tool_use("ask_data", {"instruction": "combien ?"})  # noqa: E731
    count = [reply(tool_use("count_customers", {})), reply(text("10 000 clients."))]
    script = [reply(ask(), ask(), ask())] + count + count + [reply(text("Il y a 10 000 clients."))]
    supervisor, client = _supervisor(script, max_delegations=2)
    events: list[dict] = []
    supervisor.answer(ConversationStore().get(None), "combien ?", emit=events.append)

    assert sum(1 for e in events if e["type"] == "call" and e["from"] == SUP) == 2
    third_result = client.calls[-1]["messages"][-1]["content"][2]
    assert third_result["is_error"] is True and "plafond" in third_result["content"]


def test_deadline_gives_partial_answer() -> None:
    now = [0.0]
    calls = Calls()

    class SlowRetention(FakeRetention):
        def top_churn_risk(self, limit: int = 10):
            now[0] = 50.0
            return super().top_churn_risk(limit)

    script = [reply(tool_use("ask_data", {"instruction": "top"})), reply(tool_use("top_at_risk", {"limit": 3}))]
    supervisor, _ = _supervisor(script, toolbox=make_toolbox(calls, retention=SlowRetention(calls)), clock=lambda: now[0])
    result = supervisor.answer(ConversationStore().get(None), "top")

    assert result.partial is True
    assert result.answer.startswith("Je n'ai pas pu terminer à temps")
    assert "3 clients" in result.answer
    assert result.attachments[0].kind == "table"


def test_specialist_failure_still_answers() -> None:
    script = [reply(tool_use("ask_data", {"instruction": "top"})), RuntimeError("down"), reply(text("L'agent Données est indisponible."))]
    supervisor, _ = _supervisor(script)
    events: list[dict] = []
    result = supervisor.answer(ConversationStore().get(None), "top", emit=events.append)

    data_return = next(e for e in events if e["type"] == "return" and e["from"] == "DataAgent")
    assert data_return["message"].startswith("indisponible")
    assert result.answer == "L'agent Données est indisponible."
    assert result.partial is False


def test_supervisor_failure_raises() -> None:
    supervisor, _ = _supervisor([RuntimeError("down")])
    events: list[dict] = []
    with pytest.raises(ClaudeUnavailable):
        supervisor.answer(ConversationStore().get(None), "top", emit=events.append)
    assert _flow(events) == [("call", "user", SUP), ("return", SUP, "user")]


def test_invalid_customer_id_is_rejected_before_delegating() -> None:
    script = [reply(tool_use("ask_profile", {"instruction": "fiche", "customer_id": "Aurélie"})), reply(text("Je ne trouve pas ce client."))]
    supervisor, client = _supervisor(script)
    events: list[dict] = []
    supervisor.answer(ConversationStore().get(None), "fiche d'Aurélie", emit=events.append)
    assert client.calls[-1]["messages"][-1]["content"][0]["is_error"] is True
    assert not any(e["type"] == "call" and e["from"] == SUP for e in events)


def test_history_is_sent_on_next_turn() -> None:
    supervisor, client = _supervisor(TOP_TEN + [reply(text("Bonjour !"))])
    conversation = ConversationStore().get(None)
    supervisor.answer(conversation, "Les 10 clients les plus à risque")
    supervisor.answer(conversation, "Bonjour")
    messages = client.calls[-1]["messages"]
    assert messages[0] == {"role": "user", "content": "Les 10 clients les plus à risque"}
    assert messages[1] == {"role": "assistant", "content": "Voici les 10 clients les plus à risque de départ."}


def test_cancelled_turn_leaves_conversation_untouched() -> None:
    supervisor, client = _supervisor(TOP_TEN)
    conversation = ConversationStore().get(None)
    # The advisor presses "Arrêter" once the Data specialist has made its first Claude call.
    supervisor.answer(conversation, "Les 10 clients les plus à risque", cancelled=lambda: len(client.calls) >= 2)

    assert len(client.calls) == 2
    assert conversation.history == []
    assert conversation.state.last_list == []
