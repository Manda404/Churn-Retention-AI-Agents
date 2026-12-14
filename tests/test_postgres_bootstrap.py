from churn_retention_ai_agents.data.bootstrap import (
    PostgresBootstrapConfig,
    PostgresBootstrapper,
    load_postgres_bootstrap_config,
)
from churn_retention_ai_agents.logging import PROJECT_ROOT


def test_load_postgres_bootstrap_config() -> None:
    config = load_postgres_bootstrap_config("config/data_pipeline.yml")

    assert isinstance(config, PostgresBootstrapConfig)
    assert config.n_customers == 10000
    assert config.seed == 42
    assert config.reset_database is True
    assert config.csv_dir == PROJECT_ROOT / "data/raw/churn_retention_ai_agents_csv"
    assert config.dsn == "postgresql://churn_retention_ai_agents:churn_retention_ai_agents@localhost:55432/churn_retention_ai_agents"
    assert config.schema_name == "churn_retention_ai_agents"
    assert config.docker_service_name == "postgres"


def test_load_postgres_bootstrap_config_uses_environment_overrides(monkeypatch) -> None:
    monkeypatch.setenv("CHURN_RETENTION_AI_AGENTS_N_CUSTOMERS", "250")
    monkeypatch.setenv("CHURN_RETENTION_AI_AGENTS_SEED", "123")
    monkeypatch.setenv("CHURN_RETENTION_AI_AGENTS_CSV_DIR", "/tmp/churn_retention_ai_agents_custom_csv")
    monkeypatch.setenv("CHURN_RETENTION_AI_AGENTS_POSTGRES_DSN", "postgresql://user:pass@localhost:5433/db")

    config = load_postgres_bootstrap_config("config/data_pipeline.yml")

    assert config.n_customers == 250
    assert config.seed == 123
    assert str(config.csv_dir) == "/tmp/churn_retention_ai_agents_custom_csv"
    assert config.dsn == "postgresql://user:pass@localhost:5433/db"


def test_postgres_bootstrapper_keeps_config() -> None:
    config = load_postgres_bootstrap_config("config/data_pipeline.yml")
    bootstrapper = PostgresBootstrapper(config)

    assert bootstrapper.config is config
