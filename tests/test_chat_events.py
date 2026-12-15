"""POST /chat and /chat/stream on top of the Claude supervisor (scripted fake client, no real Claude)."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from churn_retention_ai_agents.api.app import create_app, get_agent_service
from churn_retention_ai_agents.api.chat_service import NO_KEY_MESSAGE, AgentAPIService
from churn_retention_ai_agents.api.schemas import AgentAnswer
from churn_retention_ai_agents.config import load_churn_model_config
from tests.agentic_fakes import FakeClient, make_toolbox, reply, text, tool_use

CONFIG = load_churn_model_config("config/churn_model.yml")

TOP_THREE = [
    reply(text("Je demande la liste à l'agent Données."), tool_use("ask_data", {"instruction": "Les 3 clients les plus à risque"})),
    reply(tool_use("top_at_risk", {"limit": 3})),
    reply(text("Voici les 3 clients.")),
    reply(text("Voici les 3 clients les plus à risque.")),
]


def _client(service: AgentAPIService) -> TestClient:
    app = create_app()
    app.dependency_overrides[get_agent_service] = lambda: service
    return TestClient(app)


def _service(script: list | None) -> AgentAPIService:
    return AgentAPIService(CONFIG, client=FakeClient(script) if script is not None else None, toolbox=make_toolbox())


def _stream(http: TestClient, body: dict) -> list[dict]:
    response = http.post("/chat/stream", json=body)
    assert response.status_code == 200
    return [json.loads(chunk[6:]) for chunk in response.text.split("\n\n") if chunk.startswith("data: ")]


def test_stream_without_key_sends_single_french_error() -> None:
    events = _stream(_client(_service(None)), {"message": "Les 10 clients les plus à risque"})
    assert [(e["type"], e["code"], e["message"]) for e in events] == [("error", "no_key", NO_KEY_MESSAGE)]


def test_chat_without_key_returns_503() -> None:
    response = _client(_service(None)).post("/chat", json={"message": "Bonjour"})
    assert response.status_code == 503
    assert response.json()["detail"] == NO_KEY_MESSAGE


def test_stream_emits_new_event_types_then_answer() -> None:
    events = _stream(_client(_service(TOP_THREE)), {"message": "Les 3 clients les plus à risque"})
    types = [event["type"] for event in events]

    assert {"call", "return", "think", "token"} <= set(types)
    assert types[-2:] == ["answer", "done"]
    assert len({event["request_id"] for event in events}) == 1
    assert [event["t"] for event in events] == sorted(event["t"] for event in events)
    assert events[-2]["text"] == "Voici les 3 clients les plus à risque."
    answer = AgentAnswer.model_validate(events[-2])
    assert answer.attachments[0]["kind"] == "table"
    assert len(answer.attachments[0]["data"]) == 3
    assert answer.agents_used == ["DataAgent"]
    assert answer.state["last_list"][0]["name"] == "Pénélope Reynaud"


def test_unknown_conversation_id_starts_a_new_one() -> None:
    events = _stream(_client(_service(TOP_THREE)), {"message": "top 3", "conversation_id": "perdu"})
    conversation_id = events[-2]["conversation_id"]
    assert conversation_id != "perdu" and len(conversation_id) == 32


def test_conversation_continues_with_the_returned_id() -> None:
    service = _service(TOP_THREE + [reply(text("Bonjour !"))])
    http = _client(service)
    first = http.post("/chat", json={"message": "top 3"}).json()
    second = http.post("/chat", json={"message": "Bonjour", "conversation_id": first["conversation_id"]}).json()
    assert second["conversation_id"] == first["conversation_id"]
    assert second["state"]["last_list"][2]["customer_id"] == "CUST_3"


def test_claude_down_gives_french_error_event() -> None:
    events = _stream(_client(_service([RuntimeError("down")])), {"message": "top 3"})
    assert (events[-1]["type"], events[-1]["code"]) == ("error", "claude_down")
    assert events[-1]["message"] == "Claude ne répond pas pour le moment. Réessayez dans un instant."


@pytest.mark.parametrize("message", ["   ", ""])
def test_blank_message_is_rejected(message: str) -> None:
    response = _client(_service(None)).post("/chat/stream", json={"message": message})
    assert response.status_code == 422


def test_closing_the_stream_cancels_the_turn() -> None:
    import threading
    import time

    release = threading.Event()
    fake = FakeClient(TOP_THREE)
    stream_call = fake._stream

    def slow_stream(**kwargs):
        release.wait(2)
        return stream_call(**kwargs)

    fake.messages.stream = slow_stream
    service = AgentAPIService(CONFIG, client=fake, toolbox=make_toolbox())
    stream = service.chat_stream("Les 3 clients les plus à risque")
    assert '"type": "call"' in next(stream)
    stream.close()  # the browser went away ("Arrêter")
    release.set()
    time.sleep(0.3)

    assert len(fake.calls) == 1
    conversation = next(iter(service.conversations._conversations.values()))
    assert conversation.history == []


def test_cancel_route_stops_the_request_and_says_so() -> None:
    import threading

    release = threading.Event()
    fake = FakeClient(TOP_THREE)
    stream_call = fake._stream

    def slow_stream(**kwargs):
        release.wait(2)
        return stream_call(**kwargs)

    fake.messages.stream = slow_stream
    service = AgentAPIService(CONFIG, client=fake, toolbox=make_toolbox())
    http = _client(service)
    stream = service.chat_stream("Les 3 clients les plus à risque")
    first = json.loads(next(stream)[6:])

    assert http.post(f"/chat/stream/{first['request_id']}/cancel").status_code == 202
    release.set()
    rest = [json.loads(chunk[6:]) for chunk in stream]

    assert rest[-1]["type"] == "cancelled"
    assert not any(event["type"] == "answer" for event in rest)
    assert len(fake.calls) == 1
    assert http.post(f"/chat/stream/{first['request_id']}/cancel").status_code == 404
