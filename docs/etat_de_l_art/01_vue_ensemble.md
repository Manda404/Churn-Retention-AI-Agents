# 01 — Vue d'ensemble

## Problème traité

> Quels clients risquent de résilier leur contrat d'assurance, pourquoi, et quelle action un conseiller peut-il engager pour les retenir ?

Churn Retention AI Agents ne se contente pas de produire un score. Le projet va jusqu'à l'action : file de clients prioritaires, justification, canal recommandé et brouillon de message, le tout interrogeable en langage naturel.

## Positionnement

| Dimension | Situation actuelle |
| --- | --- |
| Type | Projet portfolio data science + agentique, démonstrateur local |
| Domaine | Assurance IARD / vie, marché français |
| Données | 100 % synthétiques (générateur maison) |
| Exécution | Locale : Docker PostgreSQL, Poetry, Vite |
| Cloud | Aucun. La pile Databricks d'origine a été abandonnée au profit de PostgreSQL local |
| Utilisateur cible | Conseiller, gestionnaire de portefeuille, équipe marketing rétention |

## Architecture

```mermaid
flowchart LR
  GEN[Générateur synthétique] --> CSV[CSV bruts] --> ETL[ETL] --> PG[(PostgreSQL 16)]
  PG --> SPLIT[Split temporel] --> DRIFT[Drift + leakage] --> TRAIN[CatBoost + MLflow]
  TRAIN --> PRED[Prédictions batch] --> QUEUE[File prioritaire] --> REC[Recommandations]
  TRAIN --> SHAP[SHAP global]
  PG & SHAP & REC & RAG[Corpus RAG] --> AGENTS[Supervisor + 8 agents + CrewAI]
  AGENTS --> API[FastAPI] --> UI[React / Vite]
```

## Stack technique

| Couche | Technologies |
| --- | --- |
| Données | PostgreSQL 16 (Docker, port 55432), SQLAlchemy, psycopg 3, Faker, pandas, pyarrow |
| ML | CatBoost, scikit-learn, SHAP, MLflow 3.14 (store SQLite local dans `mlruns/`) |
| Agents | CrewAI ≥ 1.7, appels LLM via HTTP compatible OpenAI (Groq `llama-3.3-70b-versatile` par défaut, OpenAI en option) |
| RAG | Index local hybride TF-IDF + n-grammes de caractères, sans base vectorielle |
| API | FastAPI + Uvicorn, contrats Pydantic v2 |
| Front | React 18, Vite 6, TypeScript, Tailwind, Recharts, Framer Motion, Radix |
| Qualité | pytest, ruff, mypy (partiel) |
| Orchestration locale | Makefile, scripts CLI Poetry (`churn-retention-ai-agents-*`) |

## Chiffres clés

| Élément | Valeur |
| --- | --- |
| Code Python `src/churn_retention_ai_agents` | ~11 000 lignes, 17 sous-modules |
| Plus gros modules | agents (2 237 l.), evaluation (1 513), generation (1 214), tools (967), data (926) |
| Front `App.tsx` | 987 lignes dans un seul composant |
| Schéma SQL | 19 tables (7 dimensions, 10 faits, snapshot Customer 360, labels) |
| Volume généré | 10 000 clients, ~587 000 lignes CSV, 60 000 observations labellisées |
| Snapshots | 6 dates : 3 train (2021-2023), validation 2024, test 2025, backtest juin 2026 |
| Features modèle | 59 évaluées pour le drift, 27 en drift fort, exclues ou surveillées |
| Agents | 9 (Supervisor + 8 spécialisés) |
| Tools | 8 frontières contrôlées (SQL, KPI, profil, churn, SHAP, RAG, viz, email) |
| Endpoints API | 7 |
| Corpus RAG | 7 fiches stratégie + README |
| Tests | 83 tests (10 fichiers), tous verts après le renommage |
| Notebooks | 7 (bootstrap, entraînement, drift, file, recommandations, workflow agentique, test LLM) |
| Documentation | 9 docs dans `docs/`, README de 420 lignes |

## Historique

| Date | Commit | Étape |
| --- | --- | --- |
| 2026-08-31 | `71772fd` | Première version avec génération du dataset |
| 2026-09-01 → 09-02 | `cc2656d`, `2c4fd1f`, `1a0852d` | Itérations sur l'interface |
| 2026-09-06 | `552c854` | Refonte de l'architecture agentique et durcissement du runtime (remédiation post-audit) |
| 2026-12-08 | `05a94ba` | MLflow cantonné au projet (`mlruns/` local) |

Le projet compte **6 commits**. L'essentiel a été livré en une semaine, fin août et début septembre 2026, puis il y a eu une pause de trois mois. L'historique est trop compact pour suivre l'évolution brique par brique.
