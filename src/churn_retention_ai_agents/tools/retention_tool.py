"""Tools for reading retention priority and recommendation outputs."""

from __future__ import annotations

from churn_retention_ai_agents.config import ChurnModelConfig
from churn_retention_ai_agents.tools.sql_tool import SQLQueryResult, SQLTool


class RetentionTool:
    """Read priority customers and recommendations prepared by Churn Retention AI Agents."""

    def __init__(self, config: ChurnModelConfig, sql_tool: SQLTool | None = None) -> None:
        self.config = config
        self.sql_tool = sql_tool or SQLTool(config)

    def top_priority_clients(self, limit: int = 5) -> SQLQueryResult:
        """Return the most urgent clients to contact, ordered by priority score."""
        return self.sql_tool.query(
            f"""
            SELECT
              customer_id,
              first_name,
              last_name,
              split_name,
              region,
              agency_name,
              main_product_family,
              priority_tier,
              priority_score,
              churn_probability,
              expected_saved_value,
              recommended_action_type,
              recommended_channel,
              action_reason,
              business_context,
              mlflow_run_id
            FROM {self.config.retention_queue_fqn}
            -- The queue keeps one row per scoring snapshot: rank the latest one only, or customers repeat.
            WHERE observation_date = (SELECT max(observation_date) FROM {self.config.retention_queue_fqn})
            ORDER BY priority_score DESC, expected_saved_value DESC, churn_probability DESC
            """,
            limit=limit,
        )

    def top_recommendations(self, limit: int = 5) -> SQLQueryResult:
        """Return human-reviewable recommendations for the top priority clients."""
        return self.sql_tool.query(
            f"""
            SELECT
              recommendation_id,
              customer_id,
              first_name,
              last_name,
              priority_tier,
              priority_score,
              churn_probability,
              expected_saved_value,
              recommended_action_type,
              recommended_channel,
              recommended_offer,
              estimated_offer_value,
              advisor_message,
              decision_rationale,
              next_best_step,
              human_review_status,
              mlflow_run_id
            FROM {self.config.retention_recommendation_fqn}
            ORDER BY priority_score DESC, expected_saved_value DESC, churn_probability DESC
            """,
            limit=limit,
        )

    def recommendation_for(self, customer_id: str) -> SQLQueryResult:
        """Return the current recommendation (offer, budget, channel) for one customer."""
        return self.sql_tool.query(
            f"""
            SELECT
              recommendation_id,
              customer_id,
              first_name,
              last_name,
              priority_tier,
              priority_score,
              churn_probability,
              expected_saved_value,
              recommended_action_type,
              recommended_channel,
              recommended_offer,
              estimated_offer_value,
              advisor_message,
              decision_rationale,
              next_best_step,
              human_review_status,
              mlflow_run_id
            FROM {self.config.retention_recommendation_fqn}
            WHERE customer_id = :customer_id
            ORDER BY priority_score DESC
            """,
            params={"customer_id": customer_id},
            limit=1,
        )

    def queue_row_for(self, customer_id: str) -> SQLQueryResult:
        """Return the customer's latest retention-queue row (action, channel, offer value, reason)."""
        return self.sql_tool.query(
            f"""
            SELECT
              customer_id,
              first_name,
              last_name,
              customer_segment,
              churn_probability,
              churn_risk_band,
              estimated_annual_value,
              priority_tier,
              priority_score,
              recommended_action_type,
              recommended_channel,
              estimated_offer_value,
              action_reason,
              observation_date
            FROM {self.config.retention_queue_fqn}
            WHERE customer_id = :customer_id
            ORDER BY observation_date DESC
            """,
            params={"customer_id": customer_id},
            limit=1,
        )

    def top_churn_risk(self, limit: int = 10) -> SQLQueryResult:
        """Return the customers most likely to leave (highest churn probability), latest snapshot."""
        return self.sql_tool.query(
            f"""
            SELECT
              customer_id,
              first_name,
              last_name,
              customer_segment,
              region,
              agency_name,
              churn_probability,
              churn_risk_band,
              estimated_annual_value,
              priority_tier,
              recommended_action_type,
              recommended_channel
            FROM {self.config.retention_queue_fqn}
            WHERE observation_date = (SELECT max(observation_date) FROM {self.config.retention_queue_fqn})
            ORDER BY churn_probability DESC, estimated_annual_value DESC
            """,
            limit=limit,
        )
