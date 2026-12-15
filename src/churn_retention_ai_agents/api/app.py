"""FastAPI app exposing Churn Retention AI Agents to a local frontend."""

from __future__ import annotations

import os
from functools import lru_cache
from typing import Annotated

import uvicorn
from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from churn_retention_ai_agents.agentic import ClaudeUnavailable
from churn_retention_ai_agents.api.chat_service import (
    CLAUDE_DOWN_MESSAGE,
    NO_KEY_MESSAGE,
    AgentAPIService,
    NoClaudeKey,
)
from churn_retention_ai_agents.api.schemas import (
    AgentAnswer,
    ChatRequest,
    ChatResponse,
    RAGSearchRequest,
    ReadinessResponse,
    SQLRequest,
)
from churn_retention_ai_agents.api.transcription import (
    MAX_AUDIO_BYTES,
    TranscriptionError,
    transcribe,
)
from churn_retention_ai_agents.config import load_churn_model_config
from churn_retention_ai_agents.logging import get_logger
from churn_retention_ai_agents.rag import StrategyDocumentLoader
from churn_retention_ai_agents.tools.sql_tool import SQLTool

logger = get_logger(__name__)


def get_agent_service() -> AgentAPIService:
    """Return the cached AgentAPIService built from the project YAML config."""
    return _cached_agent_service()


@lru_cache(maxsize=1)
def _cached_agent_service() -> AgentAPIService:
    config = load_churn_model_config("config/churn_model.yml")
    return AgentAPIService(config)


AgentServiceDep = Annotated[AgentAPIService, Depends(get_agent_service)]


def create_app() -> FastAPI:
    """Create the Churn Retention AI Agents API application."""
    app = FastAPI(
        title="Churn Retention AI Agents API",
        description="Local API for Churn Retention AI Agents retention agents, PostgreSQL, RAG, SHAP, and visuals.",
        version="0.1.0",
    )
    allowed_origins = [
        origin.strip()
        for origin in os.getenv("CHURN_RETENTION_AI_AGENTS_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
        if origin.strip()
    ]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health")
    def health() -> dict[str, str]:
        """Backward-compatible liveness endpoint."""
        return {"status": "ok", "service": "churn-retention-ai-agents-agent-api", "version": "0.1.0"}

    @app.get("/health/live")
    def health_live() -> dict[str, str]:
        """Return process liveness without touching external systems."""
        return {"status": "ok", "service": "churn-retention-ai-agents-agent-api", "version": "0.1.0"}

    @app.get("/health/ready", response_model=ReadinessResponse)
    def health_ready() -> dict[str, str]:
        """Return dependency readiness using cheap checks only."""
        config = load_churn_model_config("config/churn_model.yml")
        database = "ok"
        try:
            SQLTool(config, default_limit=1).query("SELECT 1 AS ready", limit=1)
        except Exception:
            database = "unavailable"

        rag_index = "ok" if StrategyDocumentLoader("data/docs/strategy_marketing").load() else "unavailable"
        llm = "ok" if os.getenv("ANTHROPIC_API_KEY", "").strip() else "missing_key"
        model_scoring_mode = "persisted"
        status = "ready" if database == "ok" and rag_index == "ok" and llm == "ok" else "degraded"
        return {
            "status": status,
            "database": database,
            "rag_index": rag_index,
            "llm": llm,
            "model_scoring_mode": model_scoring_mode,
        }

    @app.post("/chat", response_model=AgentAnswer)
    def chat(
        request: ChatRequest,
        service: AgentServiceDep,
    ) -> dict:
        """Run one conversation turn through the Claude supervisor."""
        try:
            return service.chat(request.message, request.conversation_id)
        except NoClaudeKey as exc:
            raise HTTPException(status_code=503, detail=NO_KEY_MESSAGE) from exc
        except ClaudeUnavailable as exc:
            raise HTTPException(status_code=503, detail=CLAUDE_DOWN_MESSAGE) from exc
        except Exception as exc:
            logger.exception("Chat request failed")
            raise HTTPException(status_code=400, detail="Les agents n'ont pas pu traiter cette demande.") from exc

    @app.post("/chat/stream")
    def chat_stream(
        request: ChatRequest,
        service: AgentServiceDep,
    ) -> StreamingResponse:
        """Same as /chat, streamed as server-sent events: the agents' live events, then the answer."""
        return StreamingResponse(
            service.chat_stream(request.message, request.conversation_id),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.post("/chat/stream/{request_id}/cancel", status_code=202)
    def chat_stream_cancel(request_id: str, service: AgentServiceDep) -> dict[str, bool]:
        """Stop a streamed question: the agents stop and the stream ends with a `cancelled` event."""
        if not service.cancel(request_id):
            raise HTTPException(status_code=404, detail="Aucune demande en cours avec cet identifiant.")
        return {"cancelled": True}

    @app.post("/audio/transcribe")
    def audio_transcribe(audio: Annotated[UploadFile, File()]) -> dict[str, str]:
        """Turn the advisor's spoken question into text (Whisper on Groq)."""
        try:
            return {"text": transcribe(audio.file.read(MAX_AUDIO_BYTES + 1), audio.filename or "", audio.content_type or "")}
        except TranscriptionError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    @app.get("/customers/{customer_id}/profile", response_model=ChatResponse)
    def customer_profile(
        customer_id: str,
        service: AgentServiceDep,
    ) -> dict:
        """Return a customer profile assembled from PostgreSQL."""
        try:
            return service.customer_profile(customer_id)
        except Exception as exc:
            logger.exception("Customer profile request failed")
            raise HTTPException(status_code=400, detail="Churn Retention AI Agents could not load this customer profile.") from exc

    @app.post("/rag/search", response_model=ChatResponse)
    def rag_search(
        request: RAGSearchRequest,
        service: AgentServiceDep,
    ) -> dict:
        """Search targeted marketing strategy documents."""
        try:
            return service.rag_search(request.query, top_k=request.top_k)
        except Exception as exc:
            logger.exception("RAG search request failed")
            raise HTTPException(status_code=400, detail="Churn Retention AI Agents could not search the knowledge base.") from exc

    @app.post("/sql/query", response_model=ChatResponse)
    def sql_query(
        request: SQLRequest,
        service: AgentServiceDep,
    ) -> dict:
        """Execute a read-only SQL query through SQLTool guardrails."""
        if os.getenv("CHURN_RETENTION_AI_AGENTS_ENABLE_SQL_ENDPOINT", "false").lower() != "true":
            raise HTTPException(status_code=403, detail="The SQL endpoint is disabled.")
        try:
            return service.sql_query(request.sql, limit=request.limit)
        except Exception as exc:
            logger.exception("SQL request failed")
            raise HTTPException(status_code=400, detail="Churn Retention AI Agents rejected or failed this SQL query.") from exc

    return app


app = create_app()


def main() -> None:
    """Run the API locally with Uvicorn."""
    host = os.getenv("CHURN_RETENTION_AI_AGENTS_API_HOST", "127.0.0.1")
    port = int(os.getenv("CHURN_RETENTION_AI_AGENTS_API_PORT", "8000"))
    uvicorn.run(
        "churn_retention_ai_agents.api.app:app",
        host=host,
        port=port,
        reload=False,
    )


if __name__ == "__main__":
    main()
