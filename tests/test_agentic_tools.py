"""Guardrails of the tools the agents act through: SQL safety, model scores, email drafts, charts."""

import pandas as pd
import pytest

from churn_retention_ai_agents.config import load_churn_model_config
from churn_retention_ai_agents.modeling.churn_service import ChurnModelService
from churn_retention_ai_agents.tools.email_tool import EmailDraftingTool
from churn_retention_ai_agents.tools.sql_tool import SQLTool
from churn_retention_ai_agents.tools.visualization_tool import VisualizationTool


def test_sql_tool_rejects_mutation_keywords() -> None:
    sql_tool = SQLTool(load_churn_model_config("config/churn_model.yml"))

    with pytest.raises(ValueError, match="Unsafe SQL keyword"):
        sql_tool.validate_read_only("SELECT * FROM churn_retention_ai_agents.dim_customer; DROP TABLE x")


def test_sql_tool_wraps_query_with_limit() -> None:
    sql_tool = SQLTool(load_churn_model_config("config/churn_model.yml"), default_limit=10)

    wrapped = sql_tool._with_limit("SELECT * FROM churn_retention_ai_agents.dim_customer", limit=10)

    assert "LIMIT 10" in wrapped
    assert "churn_retention_ai_agents_agent_query" in wrapped


def test_sql_tool_rejects_tables_outside_allowlist() -> None:
    sql_tool = SQLTool(load_churn_model_config("config/churn_model.yml"))

    with pytest.raises(ValueError, match="allowlist"):
        sql_tool.validate_read_only("SELECT * FROM public.users")


@pytest.mark.parametrize(
    "sql",
    [
        "DROP TABLE churn_retention_ai_agents.dim_customer",
        "DELETE FROM churn_retention_ai_agents.dim_customer",
        "UPDATE churn_retention_ai_agents.dim_customer SET first_name = 'x'",
        "INSERT INTO churn_retention_ai_agents.dim_customer(customer_id) VALUES ('x')",
        "ALTER TABLE churn_retention_ai_agents.dim_customer ADD COLUMN x text",
        "CREATE TABLE churn_retention_ai_agents.x(id int)",
        "TRUNCATE churn_retention_ai_agents.dim_customer",
        "GRANT SELECT ON churn_retention_ai_agents.dim_customer TO public",
        "SELECT * FROM churn_retention_ai_agents.dim_customer; SELECT pg_sleep(1)",
        "SELECT pg_sleep(1)",
        "SELECT * FROM churn_retention_ai_agents.dim_customer /* DROP TABLE churn_retention_ai_agents.dim_customer */",
    ],
)
def test_sql_tool_rejects_unsafe_queries_before_execution(sql: str) -> None:
    sql_tool = SQLTool(load_churn_model_config("config/churn_model.yml"))

    with pytest.raises(ValueError):
        sql_tool.validate_read_only(sql)


def test_churn_model_service_returns_explicit_persisted_mode() -> None:
    config = load_churn_model_config("config/churn_model.yml")
    service = ChurnModelService(config)

    prediction = service.from_profile_row(
        {"churn_probability": 0.63, "mlflow_run_id": "run-1", "observation_date": "2026-01-01"},
        "CUST_000123",
    )

    assert prediction.scoring_mode == "persisted"
    assert prediction.risk_level == "HIGH"
    assert prediction.predicted_churn_label == 1


def test_churn_model_service_does_not_hide_missing_scores() -> None:
    config = load_churn_model_config("config/churn_model.yml")
    service = ChurnModelService(config)

    prediction = service.from_profile_row({}, "CUST_000123")

    assert prediction.scoring_mode == "unavailable"
    assert prediction.unavailable_reason


def test_email_tool_requires_verified_recommendation_fields() -> None:
    with pytest.raises(ValueError, match="recommended_offer"):
        EmailDraftingTool().draft_from_recommendation(
            pd.Series(
                {
                    "first_name": "Nadia",
                    "last_name": "Martin",
                    "recommended_channel": "EMAIL",
                    "next_best_step": "Call before renewal.",
                }
            )
        )


def test_visualization_tool_creates_plotly_bar() -> None:
    frame = pd.DataFrame({"region": ["Nord", "Sud"], "clients": [12, 8]})

    result = VisualizationTool().bar(frame, x="region", y="clients")

    assert result.chart_type == "bar"
    assert "Nord" in result.interpretation
    assert result.figure is not None
    payload = result.figure.to_plotly_json()
    assert payload["data"][0]["orientation"] == "h"
    assert payload["layout"]["xaxis"]["title"]["text"] == "Customers"
    assert payload["layout"]["yaxis"]["title"]["text"] == "Region"
