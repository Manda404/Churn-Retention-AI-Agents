"""Service functions that connect FastAPI endpoints to Churn Retention AI Agents."""

from __future__ import annotations

import json
import os
import queue
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from dataclasses import asdict, is_dataclass
from typing import Any, cast

import pandas as pd
from fastapi.encoders import jsonable_encoder
from plotly.graph_objects import Figure

from churn_retention_ai_agents.agentic import (
    ClaudeUnavailable,
    ConversationStore,
    Supervisor,
    Toolbox,
    build_specialists,
)
from churn_retention_ai_agents.agentic.core import json_ready as _json_ready
from churn_retention_ai_agents.agentic.core import make_client
from churn_retention_ai_agents.agents import CustomerProfileAgent, StrategyRAGAgent
from churn_retention_ai_agents.agents.activity import activity_item
from churn_retention_ai_agents.agents.base import AgentResponse
from churn_retention_ai_agents.api.schemas import AgentAnswer
from churn_retention_ai_agents.config import ChurnModelConfig
from churn_retention_ai_agents.logging import get_logger
from churn_retention_ai_agents.tools.sql_tool import SQLTool

logger = get_logger(__name__)


NO_KEY_MESSAGE = "Clé Claude absente : les agents ne peuvent pas travailler."
CLAUDE_DOWN_MESSAGE = "Claude ne répond pas pour le moment. Réessayez dans un instant."
FAILED_MESSAGE = "Les agents n'ont pas pu traiter cette demande."


class NoClaudeKey(RuntimeError):
    """No Anthropic API key: there are no agents to run."""


class AgentAPIService:
    """Application service wrapping the agentic supervisor for HTTP usage."""

    def __init__(self, config: ChurnModelConfig, client: Any = None, toolbox: Toolbox | None = None) -> None:
        self.config = config
        client = client if client is not None else make_client()
        self.supervisor = (
            Supervisor(
                client,
                build_specialists(toolbox or Toolbox.from_config(config)),
                timeout_s=float(os.getenv("CHAT_TIMEOUT_S", "45")),
                agent_timeout_s=float(os.getenv("AGENT_TIMEOUT_S", "15")),
                agent_retries=int(os.getenv("AGENT_RETRIES", "1")),
                retry_delay_s=float(os.getenv("AGENT_RETRY_DELAY_S", "1")),
            )
            if client is not None
            else None
        )
        self.conversations = ConversationStore()
        self._running: dict[str, threading.Event] = {}
        self.customer_profile_agent = CustomerProfileAgent(config)
        self.rag_agent = StrategyRAGAgent()
        self.sql_tool = SQLTool(config)

    def chat(self, message: str, conversation_id: str | None = None) -> dict[str, Any]:
        """Run one conversation turn and return the AgentAnswer payload."""
        return self._answer(message, conversation_id, emit=None)

    def chat_stream(self, message: str, conversation_id: str | None = None) -> Iterator[str]:
        """Yield the agents' live events as SSE lines, then `answer` + `done` (or `cancelled`, or one fatal `error`).

        Every event carries the request's id (to cancel it) and `t`, the seconds since the question arrived.
        """
        request_id = uuid.uuid4().hex
        events: queue.Queue[dict[str, Any] | None] = queue.Queue()
        stopped = threading.Event()
        self._running[request_id] = stopped
        start = time.monotonic()

        def emit(event: dict[str, Any]) -> None:
            events.put(event | {"request_id": request_id, "t": round(time.monotonic() - start, 2)})

        def run() -> None:
            try:
                payload = self._answer(message, conversation_id, emit=emit, cancelled=stopped.is_set)
                if stopped.is_set():
                    emit({"type": "cancelled"})
                else:
                    emit({"type": "answer", **payload, "text": payload["answer"]})
                    emit({"type": "done"})
            except NoClaudeKey:
                emit({"type": "error", "code": "no_key", "message": NO_KEY_MESSAGE})
            except ClaudeUnavailable:
                emit({"type": "error", "code": "claude_down", "message": CLAUDE_DOWN_MESSAGE})
            except Exception:
                logger.exception("Streamed chat request failed")
                emit({"type": "error", "code": "failed", "message": FAILED_MESSAGE})
            finally:
                events.put(None)

        # The supervisor is synchronous: it runs in its own thread and the queue hands events to the response.
        threading.Thread(target=run, daemon=True).start()
        try:
            while (event := events.get()) is not None:
                yield f"data: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"
        finally:
            # Cancel route or the browser closed the stream: the agents stop, the call in flight is closed.
            stopped.set()
            self._running.pop(request_id, None)

    def cancel(self, request_id: str) -> bool:
        """Stop a streamed question still running; False when there is none with this id."""
        stopped = self._running.get(request_id)
        if stopped is None:
            return False
        stopped.set()
        return True

    def _answer(
        self, message: str, conversation_id: str | None, emit: Any, cancelled: Callable[[], bool] = lambda: False
    ) -> dict[str, Any]:
        if self.supervisor is None:
            raise NoClaudeKey(NO_KEY_MESSAGE)
        conversation = self.conversations.get(conversation_id)
        result = self.supervisor.answer(conversation, message, emit=emit, cancelled=cancelled)
        payload = AgentAnswer(
            conversation_id=result.conversation_id,
            answer=result.answer,
            resolved=result.resolved,
            attachments=[asdict(attachment) for attachment in result.attachments],
            agents_used=result.agents_used,
            partial=result.partial,
            state=result.state,
            sources=result.sources,
            reliability=result.reliability,
        )
        return _json_ready(jsonable_encoder(payload))

    def customer_profile(self, customer_id: str) -> dict[str, Any]:
        """Return the current profile view for a single customer."""
        response = self.customer_profile_agent.by_customer_id(customer_id)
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

