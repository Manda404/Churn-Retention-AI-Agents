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


class FakeStream:
    """Stands in for `client.messages.stream(...)`: yields each text block in two deltas, then the final message."""

    def __init__(self, response: SimpleNamespace) -> None:
        self.response = response
        self.closed = False

    def __enter__(self) -> FakeStream:
        return self

    def __exit__(self, *exc: Any) -> bool:
        self.closed = True
        return False

    def __iter__(self):
        for block in self.response.content:
            if block.type == "text":
                middle = len(block.text) // 2
                for part in (block.text[:middle], block.text[middle:]):
                    if part:
                        yield SimpleNamespace(type="text", text=part)

    def get_final_message(self) -> SimpleNamespace:
        return self.response


class FakeClient:
    """Replays scripted responses in call order.

    A script item is a response, an Exception (raised), or a callable returning one of those (for side effects
    such as moving a fake clock forward).
    """

    def __init__(self, script: list[Any]) -> None:
        self.script = list(script)
        self.calls: list[dict[str, Any]] = []
        self.streams: list[FakeStream] = []
        self.messages = SimpleNamespace(stream=self._stream)

    def _stream(self, **kwargs: Any) -> FakeStream:
        # Snapshot messages: the loop keeps appending to the same list.
        self.calls.append(kwargs | {"messages": [dict(m) for m in kwargs["messages"]]})
        if not self.script:
            raise AssertionError("script épuisé")
        item = self.script.pop(0)
        if callable(item) and not isinstance(item, Exception):
            item = item()
        if isinstance(item, Exception):
            raise item
        stream = FakeStream(item)
        self.streams.append(stream)
        return stream


# --- Fake tools behind the specialists ---------------------------------------------------------

import pandas as pd  # noqa: E402

from churn_retention_ai_agents.config import load_churn_model_config  # noqa: E402
from churn_retention_ai_agents.tools import EmailDraftingTool  # noqa: E402
from churn_retention_ai_agents.tools.sql_tool import SQLQueryResult  # noqa: E402

CONFIG = load_churn_model_config("config/churn_model.yml")

NAMES = [
    ("Pénélope", "Reynaud"), ("Laure", "Baudry"), ("Aurélie", "Chauveau"), ("Anastasie", "Rossi"), ("Joseph", "Launay"),
    ("Nicole", "Ferrand"), ("Rémy", "Joubert"), ("Bernadette", "Bonnin"), ("Lucas", "Thierry"), ("Michelle", "Maury"),
]


def ranking_frame(n: int = 10) -> pd.DataFrame:
    return pd.DataFrame(
        [
            {"customer_id": f"CUST_{i}", "first_name": first, "last_name": last, "churn_probability": round(0.228 - i / 1000, 3)}
            for i, (first, last) in enumerate(NAMES[:n], start=1)
        ]
    )


def _result(frame: pd.DataFrame) -> SQLQueryResult:
    return SQLQueryResult(frame, "fixture", len(frame), False)


class Calls:
    def __init__(self) -> None:
        self.log: list[tuple[str, tuple, dict]] = []

    def __call__(self, name: str, *args, **kwargs) -> None:
        self.log.append((name, args, kwargs))


class FakeRetention:
    def __init__(self, calls: Calls, recommendation: dict | None = None, queue_row: dict | None = None) -> None:
        self.calls, self.recommendation, self.queue_row = calls, recommendation, queue_row

    def top_churn_risk(self, limit: int = 10):
        self.calls("top_churn_risk", limit=limit)
        return _result(ranking_frame(min(limit, 10)))

    def top_priority_clients(self, limit: int = 5):
        self.calls("top_priority_clients", limit=limit)
        return _result(ranking_frame(min(limit, 10)))

    def recommendation_for(self, customer_id: str):
        self.calls("recommendation_for", customer_id)
        return _result(pd.DataFrame([self.recommendation] if self.recommendation else []))

    def queue_row_for(self, customer_id: str):
        self.calls("queue_row_for", customer_id)
        return _result(pd.DataFrame([self.queue_row] if self.queue_row else []))


class FakeSearch:
    def __init__(self, calls: Calls) -> None:
        self.calls = calls

    def count_customers(self) -> int:
        self.calls("count_customers")
        return 10000

    def search(self, **kwargs):
        self.calls("search", **kwargs)
        return _result(ranking_frame(2))


class FakeProfile:
    def __init__(self, calls: Calls, rows: dict[str, dict]) -> None:
        self.calls, self.rows = calls, rows

    def by_customer_id(self, customer_id: str, limit: int = 1):
        self.calls("profile", customer_id)
        return _result(pd.DataFrame([self.rows[customer_id]] if customer_id in self.rows else []))


class FakePrediction:
    def __init__(self, calls: Calls) -> None:
        self.calls = calls

    def by_customer_id(self, customer_id: str):
        self.calls("prediction", customer_id)
        if customer_id != "CUST_3":
            return _result(pd.DataFrame())
        return _result(pd.DataFrame([{"customer_id": "CUST_3", "churn_probability": 0.2206, "churn_risk_band": "MEDIUM"}]))

    def risk_level(self, probability):
        return "MEDIUM"


class FakeExplainability:
    def top_business_drivers(self, top_n: int = 5) -> list[str]:
        return ["price_sensitivity_score: increases_churn_risk (37.3%)", "loyalty_score: increases_churn_risk (35.7%)"][:top_n]


class FakeRAG:
    def corrective_search(self, query: str, top_k: int = 5):
        frame = pd.DataFrame([{"title": "Clients sensibles au prix", "source": "prix.md", "content": "Proposer une revue de contrat."}])
        return frame, {"retrieval_status": "relevant"}


class FakeKPI:
    def __init__(self, calls: Calls) -> None:
        self.calls = calls

    def churn_by_segment(self):
        self.calls("churn_by_segment")
        return _result(
            pd.DataFrame(
                [
                    {"customer_segment": "PRICE_SENSITIVE", "clients": 2362, "value_at_risk": 242282.32},
                    {"customer_segment": "HIGH_VALUE", "clients": 706, "value_at_risk": 59047.71},
                ]
            )
        )


PROFILE_3 = {
    "customer_id": "CUST_3", "first_name": "Aurélie", "last_name": "Chauveau", "customer_segment": "PRICE_SENSITIVE",
    "price_sensitivity_score": 0.82, "complaints_6m": 1, "churn_probability": 0.2206, "region": "Île-de-France",
}

RECOMMENDATION_3 = {
    "customer_id": "CUST_3", "first_name": "Aurélie", "last_name": "Chauveau",
    "recommended_offer": "Revue de contrat", "next_best_step": "Appeler sous 48 h", "recommended_channel": "EMAIL",
    "estimated_offer_value": 120.0, "decision_rationale": "sensible au prix", "human_review_status": "PENDING_REVIEW",
}


def make_toolbox(calls: Calls | None = None, **overrides):
    from churn_retention_ai_agents.agentic.specialists import Toolbox

    calls = calls or Calls()
    parts = {
        "retention": FakeRetention(calls, RECOMMENDATION_3),
        "search": FakeSearch(calls),
        "profile": FakeProfile(calls, {"CUST_3": PROFILE_3}),
        "prediction": FakePrediction(calls),
        "explainability": FakeExplainability(),
        "rag": FakeRAG(),
        "kpi": FakeKPI(calls),
        "email": EmailDraftingTool(),
    }
    return Toolbox(**(parts | overrides))
