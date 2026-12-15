from __future__ import annotations

import json

from churn_retention_ai_agents.agentic.core import Tool, ToolOutput, make_client, run_tool_loop
from tests.agentic_fakes import FakeClient, reply, text, tool_use


def _tool(run) -> Tool:
    return Tool(name="ping", description="test", input_schema={"type": "object", "properties": {}}, run=run)


def _loop(client, tools, events=None, **kw):
    params = {"max_turns": 4, "deadline": float("inf")} | kw
    return run_tool_loop(
        client, agent="DataAgent", system="sys", messages=[{"role": "user", "content": "q"}],
        tools=tools, emit=events.append if events is not None else None, **params,
    )


def test_loop_runs_tool_then_returns_text() -> None:
    client = FakeClient([reply(text("Je regarde."), tool_use("ping", {"x": 1})), reply(text("Fini."))])
    events: list[dict] = []
    result = _loop(client, [_tool(lambda _: ToolOutput({"ok": 1}, "ping ok"))], events)

    assert result.text == "Fini."
    assert result.stopped == "done"
    assert [(e["type"], e["agent"]) for e in events] == [("thought", "DataAgent"), ("tool", "DataAgent")]
    assert events[0]["text"] == "Je regarde."
    assert (events[1]["tool"], events[1]["summary"]) == ("ping", "ping ok")
    tool_result = client.calls[1]["messages"][-1]["content"][0]
    assert tool_result["type"] == "tool_result"
    assert json.loads(tool_result["content"]) == {"ok": 1}


def test_loop_turns_tool_exception_into_error_result() -> None:
    def boom(_):
        raise ValueError("boom")

    client = FakeClient([reply(tool_use("ping", {})), reply(text("ok"))])
    events: list[dict] = []
    _loop(client, [_tool(boom)], events)

    assert client.calls[1]["messages"][-1]["content"][0]["is_error"] is True
    assert events[-1]["summary"].startswith("échec")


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


def test_each_call_is_capped_by_the_time_left() -> None:
    client = FakeClient([reply(text("ok"))])
    _loop(client, [], deadline=45.0, clock=lambda: 40.0)
    assert client.calls[0]["timeout"] == 5.0


def test_loop_stops_when_cancelled() -> None:
    client = FakeClient([])
    result = _loop(client, [], cancelled=lambda: True)
    assert result.stopped == "cancelled"
    assert client.calls == []
