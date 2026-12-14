# 03 — Constats et risques

Classement : **Critique** (fausse une conclusion ou bloque un usage) · **Important** (dette réelle) · **Mineur** (hygiène).

## Critiques

### C1 — Le modèle s'appuie sur des variables latentes du générateur

`price_sensitivity_score`, `loyalty_score`, `service_sensitivity_score`, `claim_propensity_score` et `digital_engagement_score` sont des scores internes que le générateur utilise pour *fabriquer* le comportement des clients. Ils figurent dans `NUMERIC_FEATURES` (`src/churn_retention_ai_agents/features/preprocessing.py`) et représentent ensemble plus de 80 % de l'importance SHAP.

- **Pourquoi c'est grave :** un vrai assureur ne dispose pas de ces scores. Le modèle apprend la recette du générateur au lieu d'apprendre à partir de signaux observables (hausse de prime, incidents de paiement, réclamations…). Toute conclusion sur la « performance » ou les « drivers du churn » est donc biaisée.
- **Ce qui existe déjà :** `latent_churn_risk_band` est bien exclue (`ALWAYS_EXCLUDED_FEATURES`). Il suffit d'appliquer la même règle aux autres scores latents, ou de les présenter comme des scores issus d'un modèle amont documenté.

### C2 — La métrique « Churn Model » du rapport d'évaluation ne mesure pas le modèle

`evaluation/run_evaluation.py` appelle `ChurnModelArtifactEvaluator.evaluate_csv` sur `data/raw/churn_retention_ai_agents_csv/churn_label.csv`, colonne `churn_probability`. Cette colonne vient du générateur. L'AUC de 0,805 affichée dans `evaluation/reports/agentic_evaluation_report.md` est donc la qualité du *processus de génération*, pas celle de CatBoost (≈ 0,62 en validation croisée temporelle).

- **Correction :** lire la table `churn_prediction` (ou un export des prédictions CatBoost) sur le split test.

### C3 — Le seuil de décision rend la priorisation inutilisable

Au seuil 0,14, 52 % des clients du test sont alertés, avec une précision de 16,5 % pour un taux de base de 13,1 %. Pour un conseiller, cela revient à contacter un client sur deux. La grille de seuils (`threshold_tradeoff_grid.csv`) montre que les seuils de 0,02 à 0,10 alertent 100 % des clients, ce qui confirme que les probabilités sont tassées et mal calibrées.

- **Correction :** raisonner en capacité de contact (top-K, recall@top 10 %) plutôt qu'en seuil fixe, et calibrer les probabilités.

### C4 — La démo ne se lance pas proprement depuis le Makefile

- Le `Makefile` code en dur `PYTHON := .venv/bin/python` pour `data-status`, `app` et `eval-agentic`.
- `make app` sert le dossier `app/` brut avec `http.server`. `index.html` charge `/src/main.tsx`, que le navigateur ne peut pas exécuter.

## Importants

| # | Constat | Où |
| --- | --- | --- |
| I1 | Scoring live et SHAP local annoncés, non implémentés. `ChurnModelService.live_score` renvoie toujours `unavailable` | `modeling/churn_service.py` |
| I2 | Le modèle est loggé dans MLflow (`log_model`), mais ni rechargé ni enregistré au registry (`register_model: false`) | `pipelines/train_churn.py`, `config/churn_model.yml` |
| I3 | CrewAI ne pilote que le plan. Les tools métier s'exécutent hors CrewAI : la mention « CrewAI » surévalue l'intégration réelle | `crews/retention_crew.py` |
| I4 | Prompts versionnés jamais chargés par le code | `src/churn_retention_ai_agents/prompts/` |
| I5 | Aucune authentification sur l'API, alors que `/chat` déclenche des appels LLM payants | `api/app.py` |
| I6 | Aucune CI. Les 83 tests et ruff ne tournent que si quelqu'un les lance | — |
| I7 | Pas de boucle de retour : les actions de rétention n'alimentent ni le modèle ni la mesure d'efficacité | `fact_retention_action` |
| I8 | Pas de capture tokens / coût LLM, donc aucun pilotage budgétaire | `agents/llm_reasoning_agent.py` |
| I9 | Évaluation agentique uniquement sur fixtures déterministes : la qualité avec le vrai LLM n'est jamais mesurée | `evaluation/` |

## Mineurs

| # | Constat |
| --- | --- |
| M1 | `app/src/sample-data.ts` est du code mort |
| M2 | `App.tsx` fait 987 lignes dans un seul fichier |
| M3 | Ports incohérents : README 5173, Makefile 5500 |
| M4 | `docs/02_etat_de_l_art_churn_retention_ai_agents.md` et `docs/project_structure.md` sont obsolètes |
| M5 | `docs/05_…` contient des chemins absolus locaux et une marque tierce |
| M6 | Le `.gitignore` ignore `agents.yml`, `churn_model.yml` et `data_pipeline.yml` sans préfixe : une copie de ces fichiers ailleurs dans le dépôt serait ignorée sans prévenir |
| M7 | 6 commits seulement, dont un de refonte massive : historique difficile à relire |
| M8 | Le dossier parent `2-LLops-Databricks-Projects` mentionne Databricks alors que cette pile a été abandonnée |

## Points forts à préserver

- **Honnêteté du runtime** : modes `persisted` / `live` / `unavailable`, avertissement quand le SHAP est global, `NOT_AVAILABLE` dans les rapports. C'est rare et précieux.
- **Rigueur temporelle** : split par date d'observation, backtest, validation croisée glissante, audit de leakage explicite.
- **Garde-fous SQL** solides : lecture seule, allowlist, paramètres, timeout.
- **Contrats typés** de bout en bout (Pydantic côté Python, types TS côté front).
- **Repli déterministe** partout : la démo fonctionne sans clé LLM.
