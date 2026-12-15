"""Service functions that connect FastAPI endpoints to Churn Retention AI Agents."""

from __future__ import annotations

import json
import queue
import threading
from collections.abc import Iterator
from dataclasses import asdict, is_dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any, cast

import pandas as pd
from fastapi.encoders import jsonable_encoder
from plotly.graph_objects import Figure

from churn_retention_ai_agents.agents import StrategyRAGAgent, SupervisorAgent
from churn_retention_ai_agents.agents.activity import activity_item
from churn_retention_ai_agents.agents.base import AgentResponse
from churn_retention_ai_agents.api.schemas import ChatResponse
from churn_retention_ai_agents.config import ChurnModelConfig
from churn_retention_ai_agents.logging import get_logger
from churn_retention_ai_agents.tools.sql_tool import SQLTool

logger = get_logger(__name__)


class AgentAPIService:
    """Small application service wrapping Churn Retention AI Agents for HTTP usage."""

    def __init__(self, config: ChurnModelConfig) -> None:
        self.config = config
        self.supervisor = SupervisorAgent(config)
        self.rag_agent = StrategyRAGAgent()
        self.sql_tool = SQLTool(config)

    def chat(self, message: str, limit: int = 5) -> dict[str, Any]:
        """Run the supervisor and serialize its response for the frontend."""
        response = self.supervisor.answer(message, limit=limit)
        return serialize_agent_response(response)

    def chat_stream(self, message: str, limit: int = 5) -> Iterator[str]:
        """Yield the supervisor's call/return events as SSE lines, then the same answer as /chat."""
        events: queue.Queue[dict[str, Any] | None] = queue.Queue()

        def run() -> None:
            try:
                response = self.supervisor.answer(message, limit=limit, emit=events.put)
                payload = jsonable_encoder(ChatResponse.model_validate(serialize_agent_response(response)))
                events.put({"type": "answer", "payload": payload})
            except Exception:
                logger.exception("Streamed chat request failed")
                events.put({"type": "error", "message": "Les agents n'ont pas pu traiter cette demande."})
            finally:
                events.put(None)

        # The supervisor is synchronous: it runs in its own thread and the queue hands events to the response.
        threading.Thread(target=run, daemon=True).start()
        while (event := events.get()) is not None:
            yield f"data: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"

    def customer_profile(self, customer_id: str) -> dict[str, Any]:
        """Return the current profile view for a single customer."""
        response = self.supervisor.customer_profile_agent.by_customer_id(customer_id)
        return serialize_agent_response(response)

    def rag_search(self, query: str, top_k: int = 5) -> dict[str, Any]:
        """Search the targeted marketing RAG corpus."""
        response = self.rag_agent.search(query, limit=top_k)
        return serialize_agent_response(response)

    def sql_query(self, sql: str, limit: int = 100) -> dict[str, Any]:
        """Execute an explicit read-only SQL query."""
        result = self.sql_tool.query(sql, limit=limit)
        response = AgentResponse(
            agent_name="SQLTool",
            answer=f"Query executed with {result.row_count} returned rows.",
            data=result.dataframe,
            metadata={
                "sql": result.sql,
                "row_count": result.row_count,
                "truncated": result.truncated,
                "activity": [
                    activity_item(
                        id="step_1",
                        agent="SQLTool",
                        tool="SQLTool",
                        business_label="Customer Data",
                        status="completed",
                        summary=f"Executed read-only SQL and returned {result.row_count} rows.",
                        details={
                            "rows": result.row_count,
                            "truncated": result.truncated,
                            "sql": result.sql,
                        },
                    )
                ],
            },
            business_type="data_table",
        )
        return serialize_agent_response(response)


def serialize_agent_response(response: AgentResponse) -> dict[str, Any]:
    """Convert an AgentResponse to a JSON-ready API payload."""
    payload: dict[str, Any] = {
        "agent_name": response.agent_name,
        "answer": response.answer,
        "response_type": "text",
        "business_type": response.business_type,
        "data": None,
        "figure": None,
        "metadata": _json_ready(response.metadata),
    }

    if isinstance(response.data, pd.DataFrame):
        payload["response_type"] = "table"
        payload["data"] = _dataframe_records(response.data)
        return payload

    if isinstance(response.data, Figure):
        payload["response_type"] = "plotly"
        payload["figure"] = response.data.to_plotly_json()
        return _json_ready(payload)

    if is_dataclass(response.data):
        payload["response_type"] = "email_draft"
        payload["data"] = asdict(cast(Any, response.data))
        return _json_ready(payload)

    if isinstance(response.data, list | dict):
        payload["response_type"] = "records"
        payload["data"] = response.data
        return _json_ready(payload)

    payload["data"] = response.data
    return _json_ready(payload)


def _dataframe_records(dataframe: pd.DataFrame) -> list[dict[str, Any]]:
    """Serialize DataFrame rows while preserving readable dates and decimals."""
    return [_json_ready(row) for row in dataframe.to_dict(orient="records")]


def _json_ready(value: Any) -> Any:
    """Recursively convert common Python objects to JSON-compatible values."""
    if isinstance(value, dict):
        return {str(key): _json_ready(item) for key, item in value.items()}
    if isinstance(value, list | tuple):
        return [_json_ready(item) for item in value]
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    if hasattr(value, "tolist"):
        return _json_ready(value.tolist())
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    if hasattr(value, "item"):
        try:
            return _json_ready(value.item())
        except ValueError:
            return _json_ready(value.tolist()) if hasattr(value, "tolist") else str(value)
    return value
