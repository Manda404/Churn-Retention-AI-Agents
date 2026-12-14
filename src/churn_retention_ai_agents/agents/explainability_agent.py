"""Agent that exposes SHAP explanations in business language."""

from __future__ import annotations

from churn_retention_ai_agents.agents.activity import activity_item
from churn_retention_ai_agents.agents.base import AgentResponse
from churn_retention_ai_agents.config import ChurnModelConfig
from churn_retention_ai_agents.tools.explainability_tool import ExplainabilityTool


class ExplainabilityAgent:
    """Summarize global and future local SHAP explanations for Churn Retention AI Agents."""

    def __init__(
        self,
        config: ChurnModelConfig,
        explainability_tool: ExplainabilityTool | None = None,
    ) -> None:
        self.config = config
        self.explainability_tool = explainability_tool or ExplainabilityTool(config)

    def global_drivers(self, top_n: int = 5) -> AgentResponse:
        """Return top global churn drivers from the SHAP training artifact."""
        summary = self.explainability_tool.global_shap_summary(top_n=top_n)
        drivers = self.explainability_tool.top_business_drivers(top_n=top_n)
        answer = "Top global model drivers: " + "; ".join(drivers)
        if not drivers:
            answer = "No global SHAP artifact is available yet."
        return AgentResponse(
            agent_name="ExplainabilityAgent",
            answer=answer,
            data=summary,
            metadata={
                "artifact": str(self.config.shap_summary_path),
                "top_n": top_n,
                "scope": "global",
                "activity": [
                    activity_item(
                        id="step_1",
                        agent="ExplainabilityAgent",
                        tool="ExplainabilityTool",
                        business_label="Global Risk Explanation",
                        status="completed",
                        summary=(
                            f"Loaded {len(drivers)} global SHAP drivers."
                            if drivers
                            else "No global SHAP artifact is available."
                        ),
                        details={
                            "scope": "global",
                            "drivers": len(drivers),
                        },
                        sources=[{"type": "artifact", "path": str(self.config.shap_summary_path)}],
                    )
                ],
            },
            business_type="risk_explanation",
        )
