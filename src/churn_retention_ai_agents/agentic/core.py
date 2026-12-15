"""The tool-use loop shared by the supervisor and the specialists, plus the types they exchange."""

from __future__ import annotations

import json
import os
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

import anthropic
import pandas as pd

from churn_retention_ai_agents.agents.events import Emit
from churn_retention_ai_agents.logging import get_logger

logger = get_logger(__name__)

__all__ = [
    "Attachment",
    "Emit",
    "LoopResult",
    "Tool",
    "ToolOutput",
    "frame_rows",
    "json_ready",
    "make_client",
    "model_name",
    "run_tool_loop",
]


def model_name() -> str:
    return os.getenv("LLM_MODEL", "claude-haiku-5-5")


@dataclass(frozen=True)
class Attachment:
    """Data shown to the user exactly as a tool returned it; Claude never rewrites it."""

    kind: Literal["table", "chart", "email_draft", "sources", "profile"]
    title: str
    data: Any


@dataclass(frozen=True)
class ToolOutput:
    content: Any
    summary: str
    attachment: Attachment | None = None
    is_error: bool = False


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    input_schema: dict[str, Any]
    run: Callable[[dict[str, Any]], ToolOutput]


@dataclass
class LoopResult:
    text: str
    outputs: list[tuple[str, ToolOutput]]
    stopped: Literal["done", "max_turns", "deadline", "llm_error", "cancelled"]
    error: str | None = None  # "timeout", "api_<status>", "network" or "error" when Claude failed


def make_client() -> anthropic.Anthropic | None:
    """Return a Claude client, or None when no API key is configured."""
    api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    if not api_key:
        return None
    return anthropic.Anthropic(api_key=api_key, timeout=float(os.getenv("LLM_TIMEOUT_SECONDS", "15")), max_retries=0)


def run_tool_loop(
    client: Any,
    *,
    agent: str,
    system: str,
    messages: list[dict[str, Any]],
    tools: list[Tool],
    max_turns: int,
    deadline: float,
    on_text: Callable[[str], None] | None = None,
    on_thought: Callable[[str], None] | None = None,
    clock: Callable[[], float] = time.monotonic,
    cancelled: Callable[[], bool] = lambda: False,
) -> LoopResult:
    """Let Claude call `tools` for up to `max_turns` turns.

    Every call is streamed: `on_text` gets the text as it arrives, and a cancel or the deadline closes the call in
    flight. Text written before a tool call goes to `on_thought` once the turn turns out to be a tool turn.
    """
    by_name = {tool.name: tool for tool in tools}
    tool_specs = [{"name": t.name, "description": t.description, "input_schema": t.input_schema} for t in tools]
    outputs: list[tuple[str, ToolOutput]] = []
    turns = 0
    while True:
        if cancelled():
            return LoopResult("", outputs, "cancelled")
        if clock() >= deadline:
            return LoopResult("", outputs, "deadline")
        request: dict[str, Any] = {
            "model": model_name(),
            "max_tokens": 2048,
            "system": system,
            "messages": messages,
            # Short, tool-driven turns: no thinking, lowest effort (cost and latency).
            "thinking": {"type": "disabled"},
            "output_config": {"effort": "low"},
        }
        if tool_specs:
            request["tools"] = tool_specs
        exhausted = turns >= max_turns
        if exhausted and tool_specs:
            request["tool_choice"] = {"type": "none"}
        try:
            # A call never runs past the deadline: the read timeout is capped, and the stream is checked as it arrives.
            with client.messages.stream(**request, timeout=max(1.0, deadline - clock())) as stream:
                for event in stream:
                    if cancelled():
                        return LoopResult("", outputs, "cancelled")  # leaving the block closes the HTTP call
                    if clock() >= deadline:
                        return LoopResult("", outputs, "deadline", "timeout")
                    if on_text and event.type == "text":
                        on_text(event.text)
                response = stream.get_final_message()
        except Exception as exc:  # anthropic.APIError, timeouts, network: the caller decides what to say
            logger.warning("Claude call failed for %s: %s", agent, exc)
            return LoopResult("", outputs, "llm_error", error_code(exc))
        if cancelled():
            return LoopResult("", outputs, "cancelled")
        if clock() >= deadline:
            return LoopResult("", outputs, "deadline", "timeout")

        texts = [block.text for block in response.content if block.type == "text" and block.text.strip()]
        uses = [block for block in response.content if block.type == "tool_use"]
        if response.stop_reason != "tool_use" or not uses or exhausted:
            return LoopResult("\n".join(texts).strip(), outputs, "max_turns" if exhausted else "done")

        if on_thought and texts:
            on_thought("\n".join(texts).strip())
        results = []
        for use in uses:
            if cancelled():
                return LoopResult("", outputs, "cancelled")
            output = _run_tool(by_name.get(use.name), use.name, use.input)
            outputs.append((use.name, output))
            results.append(
                {
                    "type": "tool_result",
                    "tool_use_id": use.id,
                    "content": json.dumps(output.content, ensure_ascii=False, default=str),
                    "is_error": output.is_error,
                }
            )
        messages.append({"role": "assistant", "content": response.content})
        messages.append({"role": "user", "content": results})
        turns += 1


def error_code(exc: Exception) -> str:
    """Short, stable code for a failed Claude call."""
    if isinstance(exc, anthropic.APITimeoutError):
        return "timeout"
    if isinstance(exc, anthropic.APIStatusError):
        return f"api_{exc.status_code}"
    if isinstance(exc, anthropic.APIConnectionError):
        return "network"
    return "error"


def _run_tool(tool: Tool | None, name: str, arguments: Any) -> ToolOutput:
    if tool is None:
        output = ToolOutput({"erreur": f"outil inconnu : {name}"}, f"échec : outil inconnu {name}", is_error=True)
    else:
        try:
            output = tool.run(arguments if isinstance(arguments, dict) else {})
        except Exception as exc:
            logger.warning("Tool %s failed: %s", name, exc)
            output = ToolOutput({"erreur": str(exc)}, f"échec : {exc}", is_error=True)
    return output


def frame_rows(dataframe: pd.DataFrame) -> list[dict[str, Any]]:
    """DataFrame rows as JSON-ready dicts."""
    return [json_ready(row) for row in dataframe.to_dict(orient="records")]


def json_ready(value: Any) -> Any:
    """Recursively convert common Python objects to JSON-compatible values."""
    if isinstance(value, dict):
        return {str(key): json_ready(item) for key, item in value.items()}
    if isinstance(value, list | tuple):
        return [json_ready(item) for item in value]
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    if hasattr(value, "tolist"):
        return json_ready(value.tolist())
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    if hasattr(value, "item"):
        try:
            return json_ready(value.item())
        except ValueError:
            return json_ready(value.tolist()) if hasattr(value, "tolist") else str(value)
    return value
