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

import json  # noqa: E402

import anthropic  # noqa: E402
import httpx  # noqa: E402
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
    kw = {"sleep": lambda _: None} | kw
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
    assert {"type": "think", "agent": SUP, "topic": "understanding", "message": second.resolved} in events
    assert second.state["current"] == {"customer_id": "CUST_3", "name": "Aurélie Chauveau"}
    assert second.agents_used == ["ExplanationAgent"]


def test_events_follow_the_real_delegations() -> None:
    supervisor, _ = _supervisor(TOP_TEN)
    events: list[dict] = []
    supervisor.answer(ConversationStore().get(None), "Les 10 clients les plus à risque", emit=events.append)

    assert _flow(events) == [
        ("call", "user", SUP), ("call", SUP, "DataAgent"), ("return", "DataAgent", SUP), ("return", SUP, "user"),
    ]
    data_return = next(e for e in events if e["type"] == "return" and e["from"] == "DataAgent")
    assert data_return["data"][0]["tool"] == "top_at_risk"
    assert len(data_return["data"][0]["output"]) == 10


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
    script = [
        reply(tool_use("ask_data", {"instruction": "top"})), RuntimeError("down"), RuntimeError("down"),
        reply(text("L'agent Données est indisponible.")),
    ]
    supervisor, client = _supervisor(script)
    events: list[dict] = []
    result = supervisor.answer(ConversationStore().get(None), "top", emit=events.append)

    assert [e["code"] for e in events if e["type"] == "error"] == ["error", "error"]
    told = json.loads(client.calls[-1]["messages"][-1]["content"][0]["content"])
    assert told["statut"] == "indisponible"
    assert result.answer == "L'agent Données est indisponible."
    assert result.partial is True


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


# --- Event sequences for the live view ----------------------------------------------------------

ASK_SCORE = reply(
    tool_use("note_understanding", {"text": "la troisième = Aurélie Chauveau (CUST_3)", "customer_id": "CUST_3"}),
    tool_use("ask_prediction", {"instruction": "score de départ de CUST_3 ?", "customer_id": "CUST_3"}),
)
SCORE = [reply(tool_use("get_churn_score", {"customer_id": "CUST_3"})), reply(text("22,1 %, risque moyen."))]
TAGGED = reply(text('Elle a <src agent="prediction" field="churn_probability">22,1 %</src> de risque de partir.'))
GIVE_UP = reply(text("Je n'ai pas pu obtenir son score."))


def _overloaded() -> anthropic.InternalServerError:
    return anthropic.InternalServerError(
        "unavailable", response=httpx.Response(503, request=httpx.Request("POST", "https://api")), body=None
    )


def _sequence(events: list[dict]) -> list[tuple]:
    out = []
    for e in events:
        if e["type"] in {"call", "return", "error"}:
            out.append((e["type"], e["from"], e["to"]) + ((e["code"], e["attempt"]) if e["type"] == "error" else ()))
        elif e["type"] == "think":
            out.append(("think", e["topic"]))
        elif e["type"] == "token" and (not out or out[-1] != ("token",)):
            out.append(("token",))
    return out


def _run(script: list, **kw) -> tuple[list[dict], object, FakeClient]:
    supervisor, client = _supervisor(script, **kw)
    events: list[dict] = []
    result = supervisor.answer(ConversationStore().get(None), "Pourquoi la troisième ?", emit=events.append)
    return events, result, client


def test_normal_sequence_streams_a_sourced_answer() -> None:
    events, result, client = _run([ASK_SCORE, *SCORE, TAGGED])

    assert _sequence(events) == [
        ("call", "user", SUP), ("think", "understanding"),
        ("call", SUP, "PredictionAgent"), ("return", "PredictionAgent", SUP),
        ("think", "writing"), ("token",), ("return", SUP, "user"),
    ]
    tokens = "".join(e["text"] for e in events if e["type"] == "token")
    assert tokens == result.answer == "Elle a 22,1 % de risque de partir."
    assert result.sources == [{"start": 7, "end": 13, "agent": "PredictionAgent", "field": "churn_probability", "tool": "get_churn_score"}]
    assert result.reliability[0]["status"] == "fiable"
    assert result.partial is False
    call = next(e for e in events if e["type"] == "call" and e["to"] == "PredictionAgent")
    assert (call["params"], call["attempt"]) == ({"customer_id": "CUST_3"}, 1)
    told = json.loads(client.calls[3]["messages"][-1]["content"][1]["content"])
    assert told["donnees"][0]["sortie"]["churn_probability"] == 0.2206


def test_failed_agent_is_retried_once_then_answers() -> None:
    events, result, _ = _run([ASK_SCORE, _overloaded(), *SCORE, TAGGED])

    assert _sequence(events)[2:7] == [
        ("call", SUP, "PredictionAgent"), ("error", "PredictionAgent", SUP, "api_503", 1), ("think", "retry"),
        ("call", SUP, "PredictionAgent"), ("return", "PredictionAgent", SUP),
    ]
    retry = next(e for e in events if e["type"] == "think" and e["topic"] == "retry")
    assert retry["message"] == "relance Prédiction dans 1 s (tentative 2 sur 2)"
    assert next(e for e in events if e["type"] == "error")["message"] == "erreur 503 de l'API Claude"
    assert result.partial is False
    assert result.agents_used == ["PredictionAgent"]


def test_agent_failing_twice_gives_partial_answer() -> None:
    events, result, _ = _run([ASK_SCORE, _overloaded(), _overloaded(), GIVE_UP])

    assert _sequence(events)[2:7] == [
        ("call", SUP, "PredictionAgent"), ("error", "PredictionAgent", SUP, "api_503", 1), ("think", "retry"),
        ("call", SUP, "PredictionAgent"), ("error", "PredictionAgent", SUP, "api_503", 2),
    ]
    assert ("think", "giving_up") in _sequence(events)
    assert result.partial is True
    assert result.reliability == [
        {"agent": "PredictionAgent", "what": "Score de départ", "status": "indisponible", "tool": "", "note": "Erreur 503 de l'API Claude."}
    ]


def test_agent_timeout_is_reported_and_retried() -> None:
    now = [0.0]

    def hangs():
        now[0] += 20.0
        return reply(tool_use("get_churn_score", {"customer_id": "CUST_3"}))

    events, result, _ = _run([ASK_SCORE, hangs, hangs, GIVE_UP], clock=lambda: now[0], timeout_s=100.0)

    errors = [e for e in events if e["type"] == "error"]
    assert [(e["code"], e["attempt"], e["message"]) for e in errors] == [
        ("timeout", 1, "pas de réponse après 15 s"),
        ("timeout", 2, "pas de réponse après 15 s"),
    ]
    assert result.partial is True


def test_no_retry_when_the_question_is_cancelled() -> None:
    supervisor, client = _supervisor([ASK_SCORE, _overloaded(), *SCORE, TAGGED])
    events: list[dict] = []
    stop = lambda: any(e["type"] == "error" for e in events)  # noqa: E731
    supervisor.answer(ConversationStore().get(None), "Pourquoi ?", emit=events.append, cancelled=stop)

    assert len(client.calls) == 2
    assert not any(e["type"] == "think" and e["topic"] == "retry" for e in events)


def test_nothing_happens_after_a_cancel() -> None:
    both = reply(
        tool_use("ask_prediction", {"instruction": "score ?", "customer_id": "CUST_3"}),
        tool_use("ask_explanation", {"instruction": "pourquoi ?", "customer_id": "CUST_3"}),
    )
    supervisor, client = _supervisor([both, *SCORE, TAGGED])
    events: list[dict] = []
    stop = lambda: any(e["type"] == "call" and e["from"] == SUP for e in events)  # noqa: E731
    supervisor.answer(ConversationStore().get(None), "Pourquoi ?", emit=events.append, cancelled=stop)

    assert [(e["type"], e.get("to")) for e in events if e["type"] != "token"]== [("call", SUP), ("call", "PredictionAgent")]
    assert len(client.calls) == 1
