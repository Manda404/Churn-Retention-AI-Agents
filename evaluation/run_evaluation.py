"""Run deterministic Churn Retention AI Agents agentic evaluations and write reports."""

from __future__ import annotations

import argparse
import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

from churn_retention_ai_agents.config import PROJECT_ROOT, load_churn_model_config
from churn_retention_ai_agents.evaluation.agentic.cases import dataset_path, load_rag_cases
from churn_retention_ai_agents.evaluation.agentic.evaluators import (
    ChurnModelArtifactEvaluator,
    RAGEvaluator,
)
from churn_retention_ai_agents.rag import StrategyRetriever

LIVE_CHECK = "evaluation/live_conversation_check.py"


def run(output_dir: Path) -> dict[str, Any]:
    """Execute the deterministic evaluation suites (RAG, churn model) and persist reports.

    Routing is decided by the Claude supervisor at run time, so it is checked live by
    evaluation/live_conversation_check.py (needs an Anthropic key), not by fixed fixtures.
    """
    config = load_churn_model_config("config/churn_model.yml")
    rag_cases = load_rag_cases(dataset_path("rag_cases.json"))
    rag_report = RAGEvaluator(StrategyRetriever(PROJECT_ROOT / "data/docs/strategy_marketing"), top_k=5).evaluate(rag_cases)
    churn_metrics = ChurnModelArtifactEvaluator(config.prediction_threshold).evaluate_csv(
        PROJECT_ROOT / "data/raw/churn_retention_ai_agents_csv/churn_label.csv"
    )
    payload = {
        "audit": audit_payload(),
        "routing": {"status": f"checked live by {LIVE_CHECK} (Anthropic key required)"},
        "rag": _report_dict(rag_report),
        "churn_model": churn_metrics,
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "agentic_evaluation_report.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    (output_dir / "agentic_evaluation_report.md").write_text(render_markdown(payload), encoding="utf-8")
    return payload


def audit_payload() -> dict[str, Any]:
    """Static audit of evaluable Churn Retention AI Agents architecture elements."""
    return {
        "agents": [
            "SupervisorAgent (Claude Haiku)",
            "DataAgent",
            "ProfileAgent",
            "PredictionAgent",
            "ExplanationAgent",
            "StrategyAgent",
            "AdvisorAgent",
            "EmailAgent",
            "IndicatorsAgent",
        ],
        "tools": [
            "RetentionTool",
            "CustomerSearchTool",
            "CustomerProfileTool",
            "ChurnPredictionTool",
            "ExplainabilityTool",
            "StrategyRAGTool",
            "KPITool",
            "EmailDraftingTool",
            "SQLTool",
        ],
        "supervisor": "Claude Haiku tool loop: reads the conversation and its state, resolves references, delegates to "
        "eight Claude specialists (max 8 delegations, 4 tool turns each, 45 s), then writes the answer.",
        "churn_model": "Persisted churn probabilities in churn_label.csv and PostgreSQL churn_prediction table.",
        "shap": "Global SHAP artifact reports/tables/shap_summary.csv; customer-local SHAP is not yet persisted.",
        "rag": "Local TF-IDF StrategyRetriever over data/docs/strategy_marketing.",
        "fastapi": "/health, /health/ready, /chat, /chat/stream, /customers/{id}/profile, /rag/search, /sql/query.",
        "traces": "SSE events: resolved, call, thought, tool, return, answer, error.",
        "missing": [
            "Customer-level SHAP values aligned by observation/model version",
            "LLM token usage/cost capture",
            "Persistent conversations (in memory today)",
        ],
    }


def render_markdown(payload: dict[str, Any]) -> str:
    """Render a compact human-readable report."""
    lines = [
        "CHURN_RETENTION_AI_AGENTS AGENT EVALUATION",
        "===========================",
        "",
        "Supervisor routing",
        "------------------",
        payload["routing"]["status"],
        "",
        "RAG",
        "---",
        *_metric_lines(payload["rag"]["summary"]),
        "",
        "Churn Model",
        "-----------",
        *_metric_lines(payload["churn_model"]),
        "",
        "Audit Missing Items",
        "-------------------",
        *[f"- {item}" for item in payload["audit"]["missing"]],
    ]
    return "\n".join(lines) + "\n"


def _report_dict(report) -> dict[str, Any]:
    return {"summary": report.summary, "cases": [asdict(case) for case in report.cases]}


def _metric_lines(metrics: dict[str, Any]) -> list[str]:
    return [f"{key.replace('_', ' ').title():32} {value}" for key, value in metrics.items()]


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Churn Retention AI Agents agentic evaluation.")
    parser.add_argument("--output-dir", default="evaluation/reports", help="Directory for JSON and Markdown reports.")
    args = parser.parse_args()
    payload = run(PROJECT_ROOT / args.output_dir)
    print(render_markdown(payload))


if __name__ == "__main__":
    main()
