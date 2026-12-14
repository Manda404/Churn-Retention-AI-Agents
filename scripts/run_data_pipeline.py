"""Run the Churn Retention AI Agents CSV generation and PostgreSQL ETL pipeline."""

from __future__ import annotations

from churn_retention_ai_agents.pipelines.build_dataset import main

if __name__ == "__main__":
    main()
