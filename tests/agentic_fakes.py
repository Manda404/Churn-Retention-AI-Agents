"""Test doubles for the agentic system: a scripted Anthropic client."""

from __future__ import annotations

import itertools
from types import SimpleNamespace
from typing import Any

_ids = itertools.count(1)


def text(value: str) -> SimpleNamespace:
    return SimpleNamespace(type="text", text=value)


def tool_use(name: str, input: dict[str, Any], id: str | None = None) -> SimpleNamespace:
    return SimpleNamespace(type="tool_use", id=id or f"toolu_{next(_ids)}", name=name, input=input)


def reply(*blocks: SimpleNamespace) -> SimpleNamespace:
    stop = "tool_use" if any(block.type == "tool_use" for block in blocks) else "end_turn"
    return SimpleNamespace(content=list(blocks), stop_reason=stop)


class FakeClient:
    """Replays scripted responses in call order; an Exception in the script is raised."""

    def __init__(self, script: list[Any]) -> None:
        self.script = list(script)
        self.calls: list[dict[str, Any]] = []
        self.messages = SimpleNamespace(create=self._create)

    def _create(self, **kwargs: Any) -> Any:
        # Snapshot messages: the loop keeps appending to the same list.
        self.calls.append(kwargs | {"messages": [dict(m) for m in kwargs["messages"]]})
        if not self.script:
            raise AssertionError("script épuisé")
        item = self.script.pop(0)
        if isinstance(item, Exception):
            raise item
        return item
