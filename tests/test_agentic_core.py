from __future__ import annotations

import json

import anthropic
import httpx

from churn_retention_ai_agents.agentic.core import Tool, ToolOutput, make_client, run_tool_loop
from tests.agentic_fakes import FakeClient, reply, text, tool_use


def _tool(run) -> Tool:
    return Tool(name="ping", description="test", input_schema={"type": "object", "properties": {}}, run=run)


def _loop(client, tools, thoughts=None, **kw):
    params = {"max_turns": 4, "deadline": float("inf")} | kw
    return run_tool_loop(
        client, agent="DataAgent", system="sys", messages=[{"role": "user", "content": "q"}],
        tools=tools, on_thought=thoughts.append if thoughts is not None else None, **params,
    )


def test_loop_runs_tool_then_returns_text() -> None:
    client = FakeClient([reply(text("Je regarde."), tool_use("ping", {"x": 1})), reply(text("Fini."))])
    thoughts: list[str] = []
    result = _loop(client, [_tool(lambda _: ToolOutput({"ok": 1}, "ping ok"))], thoughts)

    assert result.text == "Fini."
    assert result.stopped == "done"
    assert thoughts == ["Je regarde."]
    assert [(name, output.summary) for name, output in result.outputs] == [("ping", "ping ok")]
    tool_result = client.calls[1]["messages"][-1]["content"][0]
    assert tool_result["type"] == "tool_result"
    assert json.loads(tool_result["content"]) == {"ok": 1}


def test_loop_streams_text_deltas() -> None:
    deltas: list[str] = []
    _loop(FakeClient([reply(text("Bonjour à vous."))]), [], on_text=deltas.append)
    assert len(deltas) == 2 and "".join(deltas) == "Bonjour à vous."


def test_cancel_closes_the_call_in_flight() -> None:
    client = FakeClient([reply(text("Une longue réponse."))])
    deltas: list[str] = []
    result = _loop(client, [], on_text=deltas.append, cancelled=lambda: len(deltas) >= 1)

    assert result.stopped == "cancelled"
    assert deltas == ["Une longu"]
    assert client.streams[0].closed is True


def test_call_past_the_deadline_is_a_timeout() -> None:
    now = [0.0]

    def slow():
        now[0] = 20.0
        return reply(tool_use("ping", {}))

    result = _loop(FakeClient([slow]), [_tool(lambda _: ToolOutput({}, "ok"))], deadline=15.0, clock=lambda: now[0])
    assert (result.stopped, result.error) == ("deadline", "timeout")
    assert result.outputs == []


def test_api_error_carries_its_status_code() -> None:
    error = anthropic.InternalServerError(
        "unavailable", response=httpx.Response(503, request=httpx.Request("POST", "https://api")), body=None
    )
    result = _loop(FakeClient([error]), [])
    assert (result.stopped, result.error) == ("llm_error", "api_503")


def test_loop_turns_tool_exception_into_error_result() -> None:
    def boom(_):
        raise ValueError("boom")

    client = FakeClient([reply(tool_use("ping", {})), reply(text("ok"))])
    result = _loop(client, [_tool(boom)])

    assert client.calls[1]["messages"][-1]["content"][0]["is_error"] is True
    assert result.outputs[0][1].summary.startswith("échec")


def test_loop_stops_after_max_turns_with_tool_choice_none() -> None:
    client = FakeClient([reply(tool_use("ping", {})), reply(tool_use("ping", {})), reply(text("bilan"))])
    result = _loop(client, [_tool(lambda _: ToolOutput({}, "ok"))], max_turns=2)

    assert client.calls[2]["tool_choice"] == {"type": "none"}
    assert result.stopped == "max_turns"
    assert result.text == "bilan"


def test_loop_respects_deadline() -> None:
    client = FakeClient([])
    result = _loop(client, [], deadline=50.0, clock=lambda: 100.0)

    assert result.stopped == "deadline"
    assert client.calls == []


def test_loop_reports_llm_error() -> None:
    result = _loop(FakeClient([RuntimeError("down")]), [])
    assert result.stopped == "llm_error"


def test_make_client_none_without_key() -> None:
    assert make_client() is None


def test_client_leaves_retries_to_the_supervisor(monkeypatch) -> None:
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    assert make_client().max_retries == 0


def test_each_call_is_capped_by_the_time_left() -> None:
    client = FakeClient([reply(text("ok"))])
    _loop(client, [], deadline=45.0, clock=lambda: 40.0)
    assert client.calls[0]["timeout"] == 5.0


def test_loop_stops_when_cancelled() -> None:
    client = FakeClient([])
    result = _loop(client, [], cancelled=lambda: True)
    assert result.stopped == "cancelled"
    assert client.calls == []
