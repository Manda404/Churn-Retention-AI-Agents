# Churn Retention AI Agents - Project Structure

```text
Churn Retention AI Agents/
├── config/                  YAML configuration files
├── app/                     local Churn Retention AI Agents web console
├── data/
│   ├── docs/                versioned RAG documents for strategy and business knowledge
│   ├── raw/                 generated source CSV files
│   ├── interim/             intermediate local datasets
│   ├── processed/           model-ready exported datasets
│   └── external/            optional external reference data
├── docs/                    architecture and project notes
├── logs/                    local runtime logs
├── notebooks/               step-by-step exploratory notebooks
├── reports/
│   ├── figures/             generated figures
│   └── tables/              generated reporting tables
├── scripts/                 thin command wrappers
├── sql/postgres/            PostgreSQL DDL
├── src/churn_retention_ai_agents/          production Python package
│   ├── data/                PostgreSQL loading, CSV ETL, bootstrap, temporal splitting
│   ├── features/            feature engineering and preprocessing contracts
│   ├── generation/          synthetic business data generation
│   ├── models/              CatBoost model class and optimization helpers
│   ├── evaluation/          metrics, confusion matrix, distribution plots
│   ├── explainability/      SHAP explainer, feature importance, agent JSON report
│   ├── tools/               read-only SQL, KPI, retention, SHAP, email, visualization tools
│   ├── agents/              supervisor, SQL, KPI, advisor, email, RAG, visualization agents
│   ├── rag/                 local strategy document loader and TF-IDF retriever
│   ├── prompts/             prompt contracts for future LLM-backed agents
│   ├── pipelines/           runnable workflows: build data, train churn model
│   ├── tracking/            MLflow runtime and UI helpers
│   ├── modeling/            compatibility wrappers for old imports
│   └── utils/               shared helpers
└── tests/                   automated tests
```

The notebooks should show the steps clearly, but reusable logic belongs in `src/churn_retention_ai_agents`.
MLflow tracking is configured through `MLFLOW_TRACKING_URI` or `config/churn_model.yml`.

## Active Python Modules

```text
src/churn_retention_ai_agents/data/bootstrap.py          class-based PostgreSQL bootstrap workflow
src/churn_retention_ai_agents/data/csv_etl.py            CSV generation and PostgreSQL loading helpers
src/churn_retention_ai_agents/data/dataset.py            ChurnDatasetLoader and SQLAlchemy DSN helper
src/churn_retention_ai_agents/data/splitting.py          TemporalDatasetSplitter and DatasetSplit
src/churn_retention_ai_agents/features/engineering.py    churn feature engineering from business dates/signals
src/churn_retention_ai_agents/features/preprocessing.py  train-fitted preprocessing and feature contract
src/churn_retention_ai_agents/models/catboost_churn.py   ChurnModelTrainer and CatBoost model helpers
src/churn_retention_ai_agents/models/optimization.py     first CatBoost search-space helpers
src/churn_retention_ai_agents/evaluation/metrics.py      binary metrics and confusion matrix reporter
src/churn_retention_ai_agents/evaluation/visualization.py class distribution plotter
src/churn_retention_ai_agents/explainability/shap.py     SHAP summaries, plot, and agent payload
src/churn_retention_ai_agents/tools/sql_tool.py          read-only SQL execution for agents
src/churn_retention_ai_agents/tools/kpi_tool.py          curated business KPI queries
src/churn_retention_ai_agents/tools/customer_profile_tool.py customer 360 context retrieval
src/churn_retention_ai_agents/tools/visualization_tool.py Plotly Express visualization generation
src/churn_retention_ai_agents/tools/rag_tool.py          targeted marketing strategy retrieval
src/churn_retention_ai_agents/rag/retriever.py           local TF-IDF retrieval for strategy docs
src/churn_retention_ai_agents/agents/supervisor.py       first local supervisor/router agent
src/churn_retention_ai_agents/api/app.py                 FastAPI application for the local web console
src/churn_retention_ai_agents/pipelines/build_dataset.py data pipeline CLI
src/churn_retention_ai_agents/pipelines/train_churn.py   training pipeline CLI and MLflow logging
```

`src/churn_retention_ai_agents/modeling/` remains only as a backward-compatible layer while notebooks
and scripts migrate to the new data science architecture.
