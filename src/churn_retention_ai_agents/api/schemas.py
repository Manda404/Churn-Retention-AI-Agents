"""Pydantic schemas used by the Churn Retention AI Agents API."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

ResponseType = Literal["text", "table", "plotly", "email_draft", "records"]
BusinessType = Literal[
    "kpi",
    "customer_ranking",
    "customer_profile",
    "customer_not_found",
    "risk_explanation",
    "retention_strategy",
    "visualization",
    "email_draft",
    "data_table",
    "data_count",
    "data_query",
    "text",
    "combination",
]


class ChatRequest(BaseModel):
    """A question from the advisor, within a conversation."""

    message: str = Field(..., min_length=1, max_length=2000)
    conversation_id: str | None = Field(default=None, max_length=64)

    @field_validator("message")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("La question est vide.")
        return value.strip()


class AgentAnswer(BaseModel):
    """The supervisor's answer, with tool data attached as-is."""

    conversation_id: str
    answer: str
    resolved: str | None = None
    attachments: list[dict[str, Any]] = Field(default_factory=list)
    agents_used: list[str] = Field(default_factory=list)
    partial: bool = False
    state: dict[str, Any] = Field(default_factory=dict)
    # Where each passage of `answer` comes from: {start, end, agent, field, tool}, positions in characters.
    sources: list[dict[str, Any]] = Field(default_factory=list)
    # How far each kind of information can be trusted: {agent, what, status, tool, note}.
    reliability: list[dict[str, str]] = Field(default_factory=list)


class ChatResponse(BaseModel):
    """Standard API response built from an AgentResponse."""

    agent_name: str
    answer: str
    response_type: ResponseType
    business_type: BusinessType = "text"
    data: Any | None = None
    figure: dict[str, Any] | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class APIErrorResponse(BaseModel):
    """Public error envelope that avoids leaking internal exception details."""

    detail: str
    code: str = "churn_retention_ai_agents_error"


class ReadinessResponse(BaseModel):
    """Dependency readiness without expensive model or agent execution."""

    status: Literal["ready", "degraded"]
    database: Literal["ok", "unavailable"]
    rag_index: Literal["ok", "unavailable"]
    llm: Literal["ok", "missing_key"]
    model_scoring_mode: Literal["persisted", "live", "unavailable"]


class RAGSearchRequest(BaseModel):
    """Request used to retrieve targeted marketing strategy documents."""

    query: str = Field(..., min_length=1)
    top_k: int = Field(default=5, ge=1, le=20)


class SQLRequest(BaseModel):
    """Explicit SQL request for trusted local exploration.

    The API still routes the query through SQLTool, so only read-only SQL is
    accepted.
    """

    sql: str = Field(..., min_length=1)
    limit: int = Field(default=100, ge=1, le=500)
