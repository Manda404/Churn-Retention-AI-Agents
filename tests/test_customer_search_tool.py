from __future__ import annotations

import pandas as pd
import pytest

from churn_retention_ai_agents.config import load_churn_model_config
from churn_retention_ai_agents.tools.customer_search_tool import CustomerSearchTool
from churn_retention_ai_agents.tools.kpi_tool import KPITool
from churn_retention_ai_agents.tools.retention_tool import RetentionTool
from churn_retention_ai_agents.tools.sql_tool import SQLQueryResult

CONFIG = load_churn_model_config("config/churn_model.yml")


class _RecordingSQLTool:
    def __init__(self, frame: pd.DataFrame | None = None) -> None:
        self.calls: list[tuple[str, dict, int | None]] = []
        self.frame = frame if frame is not None else pd.DataFrame()

    def query(self, sql: str, params: dict | None = None, limit: int | None = None) -> SQLQueryResult:
        self.calls.append((sql, params or {}, limit))
        return SQLQueryResult(self.frame, sql, len(self.frame), False)


def test_search_by_name_is_parameterized() -> None:
    sql_tool = _RecordingSQLTool()
    CustomerSearchTool(CONFIG, sql_tool=sql_tool).search(name=" Pénélope Reynaud ")
    sql, params, _ = sql_tool.calls[0]
    assert params["name_pattern"] == "%Pénélope Reynaud%"
    assert "Reynaud" not in sql
    assert "ILIKE" in sql


def test_search_combines_filters() -> None:
    sql_tool = _RecordingSQLTool()
    CustomerSearchTool(CONFIG, sql_tool=sql_tool).search(city="Lyon", region="Auvergne-Rhône-Alpes")
    sql, params, _ = sql_tool.calls[0]
    assert "lower(g.city) = lower(:city)" in sql
    assert "AND lower(g.region) = lower(:region)" in sql
    assert params == {"city": "Lyon", "region": "Auvergne-Rhône-Alpes"}


def test_search_requires_a_criterion() -> None:
    with pytest.raises(ValueError, match="au moins un critère"):
        CustomerSearchTool(CONFIG, sql_tool=_RecordingSQLTool()).search(name="  ")


def test_search_clamps_limit() -> None:
    sql_tool = _RecordingSQLTool()
    CustomerSearchTool(CONFIG, sql_tool=sql_tool).search(region="Bretagne", limit=500)
    assert sql_tool.calls[0][2] == 50


def test_count_customers_reads_the_total() -> None:
    sql_tool = _RecordingSQLTool(pd.DataFrame({"total_customers": [12000]}))
    assert CustomerSearchTool(CONFIG, sql_tool=sql_tool).count_customers() == 12000


def test_recommendation_for_filters_on_customer() -> None:
    sql_tool = _RecordingSQLTool()
    RetentionTool(CONFIG, sql_tool=sql_tool).recommendation_for("CUST_1")
    sql, params, limit = sql_tool.calls[0]
    assert params == {"customer_id": "CUST_1"}
    assert "WHERE customer_id = :customer_id" in sql
    assert limit == 1


def test_churn_by_segment_groups_by_segment() -> None:
    sql_tool = _RecordingSQLTool()
    KPITool(CONFIG, sql_tool=sql_tool).churn_by_segment()
    sql = sql_tool.calls[0][0]
    assert "GROUP BY customer_segment" in sql
    assert "value_at_risk" in sql


LATEST = "observation_date = (SELECT max(observation_date)"


def test_churn_by_segment_reads_latest_snapshot_only() -> None:
    sql_tool = _RecordingSQLTool()
    KPITool(CONFIG, sql_tool=sql_tool).churn_by_segment()
    assert LATEST in sql_tool.calls[0][0]


def test_top_priority_clients_reads_latest_snapshot_only() -> None:
    sql_tool = _RecordingSQLTool()
    RetentionTool(CONFIG, sql_tool=sql_tool).top_priority_clients(limit=10)
    assert LATEST in sql_tool.calls[0][0]


def test_queue_row_for_reads_latest_row_of_customer() -> None:
    sql_tool = _RecordingSQLTool()
    RetentionTool(CONFIG, sql_tool=sql_tool).queue_row_for("CUST_1")
    sql, params, limit = sql_tool.calls[0]
    assert params == {"customer_id": "CUST_1"}
    assert "ORDER BY observation_date DESC" in sql
    assert limit == 1


def test_top_churn_risk_orders_by_probability_on_latest_snapshot() -> None:
    sql_tool = _RecordingSQLTool()
    RetentionTool(CONFIG, sql_tool=sql_tool).top_churn_risk(limit=10)
    sql, _, limit = sql_tool.calls[0]
    assert LATEST in sql
    assert "ORDER BY churn_probability DESC" in sql
    assert limit == 10
