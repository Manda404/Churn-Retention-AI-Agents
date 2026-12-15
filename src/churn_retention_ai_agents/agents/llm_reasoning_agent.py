"""LLM-backed business explanation writer for Churn Retention AI Agents (Claude Haiku)."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any

import anthropic
from pydantic import BaseModel

from churn_retention_ai_agents.agents.llm_router import DEFAULT_MODEL
from churn_retention_ai_agents.logging import get_logger

logger = get_logger(__name__)


class _ReasoningOutput(BaseModel):
    answer: str
    confidence: float
    used_facts: list[str]


@dataclass(frozen=True)
class LLMReasoningResult:
    """Final explanation produced by an LLM from controlled evidence."""

    answer: str
    confidence: float
    used_facts: list[str]


class LLMReasoningAgent:
    """Use an LLM to write the final answer from verified reasoning facts."""

    def __init__(
        self,
        *,
        enabled: bool,
        model: str = DEFAULT_MODEL,
        api_key: str,
        timeout_seconds: float = 15.0,
    ) -> None:
        self.enabled = enabled
        self.provider = "anthropic"
        self.model = model.strip()
        self.api_key = api_key.strip()
        self.timeout_seconds = timeout_seconds
        self._client: anthropic.Anthropic | None = None

    @classmethod
    def from_env(cls) -> LLMReasoningAgent:
        enabled = os.getenv("CHURN_RETENTION_AI_AGENTS_LLM_REASONING_ENABLED", "false").lower() in {"1", "true", "yes", "on"}
        return cls(
            enabled=enabled,
            model=os.getenv("LLM_MODEL", DEFAULT_MODEL),
            api_key=os.getenv("ANTHROPIC_API_KEY", ""),
            timeout_seconds=float(os.getenv("LLM_TIMEOUT_SECONDS", "15")),
        )

    def explain_customer_risk(
        self,
        *,
        question: str,
        customer_id: str,
        deterministic_answer: str,
        reasoning: dict[str, Any],
    ) -> LLMReasoningResult | None:
        """Return an LLM-written answer, or None when unavailable."""
        if not self.enabled:
            return None
        if not self.api_key:
            logger.warning("LLM reasoning is enabled but ANTHROPIC_API_KEY is not set.")
            return None

        evidence = {
            "customer_id": customer_id,
            "prediction": reasoning.get("prediction"),
            "customer_signals": reasoning.get("signals", []),
            "global_shap_drivers": reasoning.get("shap_drivers", []),
            "recommended_action": reasoning.get("recommended_action"),
            "consistency_note": (reasoning.get("prediction") or {}).get("consistency_note")
            if isinstance(reasoning.get("prediction"), dict)
            else None,
            "fallback_answer": deterministic_answer,
        }
        try:
            if self._client is None:
                self._client = anthropic.Anthropic(api_key=self.api_key, timeout=self.timeout_seconds, max_retries=1)
            response = self._client.messages.parse(
                model=self.model,
                max_tokens=4096,
                output_config={"effort": "low"},
                system=_SYSTEM_PROMPT,
                messages=[
                    {
                        "role": "user",
                        "content": json.dumps(_json_ready({"question": question, "evidence": evidence}), ensure_ascii=False),
                    }
                ],
                output_format=_ReasoningOutput,
            )
        except (anthropic.APIStatusError, anthropic.APIConnectionError) as exc:
            logger.warning("LLM reasoning failed; using deterministic explanation: %s", exc)
            return None
        output = response.parsed_output
        if response.stop_reason == "refusal" or output is None or not output.answer.strip():
            return None
        return LLMReasoningResult(answer=output.answer.strip(), confidence=output.confidence, used_facts=output.used_facts)


_SYSTEM_PROMPT = (
    "You are the customer-risk reasoning agent of Churn Retention AI Agents, for insurance retention advisors. "
    "Write a concise business explanation in French, with correct accents, using only the supplied evidence. "
    "Never say the customer will churn with certainty; speak in probabilities. "
    "Explain the churn probability, the strongest customer signals, how the global SHAP drivers help interpret "
    "the model (they are not specific to this customer), and the next retention action. "
    "If there is a consistency note, mention it as a data-quality or calibration point. "
    "List in used_facts the evidence keys you relied on."
)


def _json_ready(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(key): _json_ready(item) for key, item in value.items()}
    if isinstance(value, list | tuple):
        return [_json_ready(item) for item in value]
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    if hasattr(value, "item"):
        try:
            return _json_ready(value.item())
        except ValueError:
            return str(value)
    return value
