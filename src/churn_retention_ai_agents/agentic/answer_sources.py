"""Where each fact of the supervisor's answer comes from, and how far it can be trusted.

The supervisor wraps every figure or fact it takes from an agent in `<src agent="key" field="name">…</src>`.
The tags are stripped before the advisor sees the text (also while it streams), and a source is kept only when the
tagged passage can be found in the data that agent actually returned: an unverified tag is dropped silently.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from churn_retention_ai_agents.agentic.specialists import SpecialistResult

_TAG = re.compile(r'<src\s+agent="([a-z_]+)"\s+field="([^"<>]*)"\s*>|</src>')
_NUMBER = re.compile(r"-?\d+(?:[.,]\d+)?")
_THOUSANDS = re.compile(r"(?<=\d)[ \u00a0\u202f](?=\d{3}\b)")
_MAX_PENDING = 120  # a "<" that has not become a tag after this many characters is plain text

# The key the supervisor writes in a tag (its ask_<key> tool) -> the agent's node name in the events.
AGENT_NODES = {
    "data": "DataAgent",
    "profile": "ProfileAgent",
    "prediction": "PredictionAgent",
    "explanation": "ExplanationAgent",
    "strategy": "StrategyAgent",
    "advisor": "AdvisorAgent",
    "email": "EmailAgent",
    "indicators": "IndicatorsAgent",
}


@dataclass(frozen=True)
class Span:
    start: int
    end: int
    agent: str
    field: str


class TagStripper:
    """Removes source tags from text that arrives in pieces, recording where each tagged passage lands."""

    def __init__(self) -> None:
        self.spans: list[Span] = []
        self._pending = ""
        self._length = 0
        self._open: tuple[int, str, str] | None = None

    def feed(self, delta: str) -> str:
        text, self._pending = self._pending + delta, ""
        out: list[str] = []
        i = 0
        while i < len(text):
            lt = text.find("<", i)
            if lt == -1:
                out.append(text[i:])
                break
            out.append(text[i:lt])
            gt = text.find(">", lt)
            if gt == -1:
                rest = text[lt:]
                if len(rest) < _MAX_PENDING and _may_become_tag(rest):
                    self._pending = rest
                    break
                out.append("<")
                i = lt + 1
                continue
            match = _TAG.fullmatch(text[lt : gt + 1])
            if match is None:
                out.append("<")
                i = lt + 1
                continue
            position = self._length + sum(len(piece) for piece in out)
            if match.group(1) is None:
                if self._open is not None:
                    start, agent, field = self._open
                    self.spans.append(Span(start, position, agent, field))
                    self._open = None
            else:
                self._open = (position, match.group(1), match.group(2))
            i = gt + 1
        clean = "".join(out)
        self._length += len(clean)
        return clean

    def finish(self) -> str:
        rest, self._pending = self._pending, ""
        self._length += len(rest)
        return rest


def _may_become_tag(text: str) -> bool:
    return text.startswith("<src") or "<src".startswith(text) or "</src>".startswith(text)


def strip_tags(text: str) -> tuple[str, list[Span]]:
    stripper = TagStripper()
    clean = stripper.feed(text) + stripper.finish()
    return clean, stripper.spans


def validate_sources(text: str, spans: list[Span], results: list[SpecialistResult]) -> list[dict[str, Any]]:
    """Keep the spans whose passage is found in what that agent returned; drop the others."""
    sources = []
    for span in spans:
        node = AGENT_NODES.get(span.agent)
        passage = text[span.start : span.end]
        if node is None or not passage.strip():
            continue
        returned = [(tool, output.content) for result in results if result.node == node and result.status == "ok"
                    for tool, output in result.outputs if not output.is_error]
        found = _find(passage, span.field, returned)
        if found is not None:
            tool, field = found
            sources.append({"start": span.start, "end": span.end, "agent": node, "field": field, "tool": tool})
    return sources


def _find(passage: str, field: str, returned: list[tuple[str, Any]]) -> tuple[str, str] | None:
    """The (tool, field) whose output holds the passage: all its numbers, or the named field when it has none."""
    passage = _THOUSANDS.sub("", passage)
    numbers = [float(n.replace(",", ".")) for n in _NUMBER.findall(passage)]
    percent = "%" in passage
    for tool, content in returned:
        leaves = _leaves(content)
        if numbers:
            if all(any(_same(value, n, percent) for _, value in leaves) for n in numbers):
                key = next(k for k, value in leaves if _same(value, numbers[0], percent))
                return tool, key or field
        elif field and any(key == field for key, _ in leaves):
            return tool, field
    return None


def _leaves(value: Any, key: str = "") -> list[tuple[str, Any]]:
    """Every (key, value) pair of nested data; numbers inside strings count too."""
    if isinstance(value, dict):
        return [leaf for k, v in value.items() for leaf in [(str(k), v), *_leaves(v, str(k))]]
    if isinstance(value, list | tuple):
        return [leaf for item in value for leaf in _leaves(item, key)]
    if isinstance(value, str):
        return [(key, float(n.replace(",", "."))) for n in _NUMBER.findall(value)]
    return []


def _same(value: Any, number: float, percent: bool) -> bool:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return False
    decimals = 1 if percent else 2
    candidates = [value, value * 100] if percent else [value]
    return any(abs(round(candidate, decimals) - number) < 10 ** -(decimals + 1) or candidate == number
               for candidate in candidates)


# --- reliability ----------------------------------------------------------------------------------

WHAT = {
    "DataAgent": "Liste de clients",
    "ProfileAgent": "Fiche client",
    "PredictionAgent": "Score de départ",
    "ExplanationAgent": "Facteurs de risque",
    "StrategyAgent": "Stratégies",
    "AdvisorAgent": "Action recommandée",
    "EmailAgent": "Brouillon d'email",
    "IndicatorsAgent": "Indicateurs",
}
GLOBAL_NOTE = "Ces facteurs décrivent le modèle en général, pas forcément ce client."
SIGNALS_NOTE = "Valeurs lues dans la fiche du client ; leur poids dans son score n'est pas calculé."


def failure_note(code: str | None) -> str:
    if code == "timeout":
        return "Pas de réponse dans le délai."
    if code and code.startswith("api_"):
        return f"Erreur {code[4:]} de l'API Claude."
    if code == "network":
        return "Réseau indisponible."
    return "L'agent a échoué."


def reliability(results: list[SpecialistResult]) -> list[dict[str, str]]:
    """One line per kind of information the agents gave, judged from what really happened (never by the LLM)."""
    last = {result.node: result for result in results}  # a retried agent counts with its last attempt
    rows: list[dict[str, str]] = []

    def row(node: str, what: str, status: str, tool: str = "", note: str = "") -> None:
        rows.append({"agent": node, "what": what, "status": status, "tool": tool, "note": note})

    for node, result in last.items():
        what = WHAT.get(node, node)
        tools = [name for name, output in result.outputs if not output.is_error]
        if result.status != "ok":
            row(node, what, "indisponible", note=failure_note(result.error))
        elif not tools:
            row(node, what, "a_verifier", note="L'agent a répondu sans données de ses outils.")
        elif node == "ExplanationAgent":
            if "global_drivers" in tools:
                row(node, what, "a_verifier", "global_drivers", GLOBAL_NOTE)
            if "customer_signals" in tools:
                row(node, "Signaux du client", "fiable", "customer_signals", SIGNALS_NOTE)
        elif node == "EmailAgent":
            row(node, what, "a_verifier", tools[-1], "Brouillon rédigé par l'IA, à relire avant envoi.")
        else:
            row(node, what, "fiable", tools[0])
    return rows
