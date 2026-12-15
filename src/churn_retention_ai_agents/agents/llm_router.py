"""Optional LLM router for the Churn Retention AI Agents supervisor (Claude Haiku)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Literal

import anthropic
from pydantic import BaseModel

from churn_retention_ai_agents.logging import get_logger

logger = get_logger(__name__)

DEFAULT_MODEL = "claude-haiku-5-5"

Intent = Literal[
    "retention", "kpi", "visualization", "email", "strategy", "customer_profile", "data_count", "data_query", "unsupported"
]


class _RouteOutput(BaseModel):
    intent: Intent
    reason: str
    confidence: float


@dataclass(frozen=True)
class LLMRoute:
    """Routing decision returned by the LLM supervisor layer."""

    intent: str
    reason: str = ""
    confidence: float = 0.0


class LLMRouter:
    """Use a chat model to classify Churn Retention AI Agents business questions.

    The LLM only decides which controlled workflow should run. It does not
    execute SQL, mutate data, or bypass the deterministic tool guardrails.
    """

    allowed_intents = {
        "retention",
        "kpi",
        "visualization",
        "email",
        "strategy",
        "customer_profile",
        "data_count",
        "data_query",
        "unsupported",
    }

    def __init__(
        self,
        *,
        enabled: bool,
        model: str = DEFAULT_MODEL,
        api_key: str,
        timeout_seconds: float = 15.0,
    ) -> None:
        self.enabled = enabled
        self.last_error: str | None = None
        self.provider = "anthropic"
        self.model = model.strip()
        self.api_key = api_key.strip()
        self.timeout_seconds = timeout_seconds
        self._client: anthropic.Anthropic | None = None

    @classmethod
    def from_env(cls) -> LLMRouter:
        """Build a router from environment variables; without ANTHROPIC_API_KEY it stays in demo mode."""
        enabled = os.getenv("CHURN_RETENTION_AI_AGENTS_LLM_ENABLED", "false").lower() in {"1", "true", "yes", "on"}
        return cls(
            enabled=enabled,
            model=os.getenv("LLM_MODEL", DEFAULT_MODEL),
            api_key=os.getenv("ANTHROPIC_API_KEY", ""),
            timeout_seconds=float(os.getenv("LLM_TIMEOUT_SECONDS", "15")),
        )

    def route(self, question: str) -> LLMRoute | None:
        """Return a route decision, or None when the LLM is unavailable."""
        self.last_error = None
        if not self.enabled:
            return None
        if not self.api_key:
            logger.warning("LLM routing is enabled but ANTHROPIC_API_KEY is not set.")
            self.last_error = "pas de clé API"
            return None

        try:
            response = self._anthropic().messages.parse(
                model=self.model,
                max_tokens=1024,
                # Routing is a short classification on the request path: no thinking, lowest effort.
                thinking={"type": "disabled"},
                output_config={"effort": "low"},
                system=_SYSTEM_PROMPT,
                messages=[{"role": "user", "content": question}],
                output_format=_RouteOutput,
            )
        except anthropic.APIStatusError as exc:
            logger.warning("LLM routing failed; falling back to deterministic routing: %s", exc)
            self.last_error = f"HTTP {exc.status_code}"
            return None
        except anthropic.APIConnectionError as exc:
            logger.warning("LLM routing failed; falling back to deterministic routing: %s", exc)
            self.last_error = "réseau indisponible"
            return None
        if response.stop_reason == "refusal" or response.parsed_output is None:
            self.last_error = "pas de réponse exploitable"
            return None
        return self._to_route(response.parsed_output)

    def _anthropic(self) -> anthropic.Anthropic:
        if self._client is None:
            self._client = anthropic.Anthropic(api_key=self.api_key, timeout=self.timeout_seconds, max_retries=1)
        return self._client

    def _parse_route(self, content: str) -> LLMRoute:
        """Validate a JSON route (kept for tests and logs replay)."""
        return self._to_route(_RouteOutput.model_validate_json(content))

    def _to_route(self, output: _RouteOutput) -> LLMRoute:
        if output.intent not in self.allowed_intents:
            raise ValueError(f"Unsupported LLM route intent: {output.intent}")
        return LLMRoute(intent=output.intent, reason=output.reason, confidence=output.confidence)


_SYSTEM_PROMPT = (
    "You are the routing supervisor for Churn Retention AI Agents, an insurance churn "
    "and retention analytics app. Classify the user question into exactly one intent: "
    "retention, kpi, visualization, email, strategy, customer_profile, data_count, data_query, unsupported. "
    "Use data_query for safe customer-data exploration that does not ask for churn prediction. "
    "Use unsupported when the question is outside Churn Retention AI Agents capabilities or cannot be "
    "mapped safely. Give a one-sentence reason and a confidence between 0 and 1. Do not write SQL."
)
