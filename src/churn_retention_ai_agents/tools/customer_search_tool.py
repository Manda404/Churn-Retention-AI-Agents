"""Read-only customer search: count, and lookup by name, city or region."""

from __future__ import annotations

from typing import Any

from churn_retention_ai_agents.config import ChurnModelConfig
from churn_retention_ai_agents.tools.sql_tool import SQLQueryResult, SQLTool


class CustomerSearchTool:
    """Find customers with parameterized queries only; values are never interpolated into SQL."""

    def __init__(self, config: ChurnModelConfig, sql_tool: SQLTool | None = None) -> None:
        self.config = config
        self.sql_tool = sql_tool or SQLTool(config)

    def count_customers(self) -> int:
        """Return the number of distinct customers."""
        result = self.sql_tool.query(
            f"SELECT count(DISTINCT customer_id) AS total_customers FROM {self.config.schema_name}.dim_customer",
            limit=1,
        )
        return int(result.dataframe.iloc[0]["total_customers"]) if not result.dataframe.empty else 0

    def search(
        self,
        *,
        name: str | None = None,
        city: str | None = None,
        region: str | None = None,
        limit: int = 20,
    ) -> SQLQueryResult:
        """Return every customer matching all the given criteria (accents and case kept as typed)."""
        clauses: list[str] = []
        params: dict[str, Any] = {}
        if name and name.strip():
            clauses.append("(c.first_name || ' ' || c.last_name) ILIKE :name_pattern")
            params["name_pattern"] = f"%{name.strip()}%"
        if city and city.strip():
            clauses.append("lower(g.city) = lower(:city)")
            params["city"] = city.strip()
        if region and region.strip():
            clauses.append("lower(g.region) = lower(:region)")
            params["region"] = region.strip()
        if not clauses:
            raise ValueError("Recherche impossible : donnez au moins un critère (nom, ville ou région).")
        schema = self.config.schema_name
        return self.sql_tool.query(
            f"""
            SELECT
              c.customer_id,
              c.first_name,
              c.last_name,
              c.customer_segment,
              a.agency_name,
              g.city,
              g.region
            FROM {schema}.dim_customer c
            JOIN {schema}.dim_agency a ON a.agency_id = c.home_agency_id
            JOIN {schema}.dim_geography g ON g.geography_id = c.geography_id
            WHERE {" AND ".join(clauses)}
            ORDER BY c.last_name, c.first_name, c.customer_id
            """,
            params=params,
            limit=max(1, min(50, limit)),
        )
