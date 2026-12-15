# 02 — Avancement par brique

Légende : ✅ fait · 🟡 partiel · ❌ absent

---

## 1. Données synthétiques et PostgreSQL — 90 %

**Fichiers :** `src/churn_retention_ai_agents/generation/synthetic.py`, `src/churn_retention_ai_agents/data/`, `sql/postgres/00_schema.sql`, `config/data_pipeline.yml`, `docker-compose.yml`

| Élément | État |
| --- | --- |
| Schéma relationnel en étoile, 19 tables avec clés étrangères | ✅ |
| Générateur à effets métier (géographie → revenu, sinistres → satisfaction, hausses de prime → churn…) | ✅ |
| Valeurs manquantes contrôlées pour rendre le preprocessing réaliste | ✅ |
| Flux CSV puis ETL ordonné par dépendances, bootstrap orienté classes | ✅ |
| Snapshots Customer 360 multi-dates et labels à horizon 90 jours | ✅ |
| CLI `churn-retention-ai-agents-build-data --reset --n-customers N` | ✅ |
| Séparation entre signaux observables et variables latentes du générateur | ❌ voir [03 § C1](03_constats_et_risques.md) |
| Migrations de schéma (Alembic ou équivalent) | ❌ DDL unique monté dans `docker-entrypoint-initdb.d` |

---

## 2. Pipeline ML churn — 70 %

**Fichiers :** `src/churn_retention_ai_agents/pipelines/train_churn.py`, `features/`, `models/`, `evaluation/`, `config/churn_model.yml`

| Élément | État |
| --- | --- |
| Split temporel train / validation / test / backtest | ✅ |
| Validation croisée temporelle (3 plis à fenêtre croissante) | ✅ |
| Analyse de drift (PSI) avec dashboard HTML et exclusion automatique des features instables | ✅ |
| Audit de leakage (5 contrôles : target, dates, proxies, features interdites) | ✅ |
| Feature engineering (ratios, urgence de renouvellement, écart digital…) | ✅ |
| CatBoost régularisé, early stopping, grille de seuils | ✅ |
| Tracking MLflow (métriques, figures, `log_model`) | ✅ |
| Prédictions écrites dans `churn_prediction` (PostgreSQL) | ✅ |
| Registry MLflow | 🟡 prévu, mais `register_model: false` |
| Recherche d'hyperparamètres | 🟡 `default_search_space` existe, pas d'optimisation lancée dans le pipeline |
| Calibration des probabilités | ❌ |
| Performance utile en production | ❌ voir ci-dessous |

**Performances mesurées** (`reports/tables/`) :

| Mesure | Valeur |
| --- | --- |
| AUC en validation croisée temporelle | 0,607 / 0,619 / 0,631 |
| Average precision (taux de base ≈ 12 %) | 0,176 – 0,185 |
| Test, seuil 0,14 : précision / rappel | 16,5 % / 65,8 % |
| Test : part de clients alertés | 52 % |
| Backtest, seuil 0,14 : précision / rappel | 16,3 % / 69,1 % |
| Lift implicite au seuil choisi | ≈ 1,26 |

En clair, le modèle sépare un peu mieux que le hasard. Au seuil retenu, il signale un client sur deux. Comme outil de priorisation, ce n'est pas encore exploitable.

---

## 3. Explicabilité SHAP — 45 %

**Fichiers :** `src/churn_retention_ai_agents/explainability/shap.py`, `tools/explainability_tool.py`, `agents/explainability_agent.py`

| Élément | État |
| --- | --- |
| SHAP global : résumé CSV, graphique, payload JSON pour les agents | ✅ |
| Distinction explicite global / local dans les réponses, avec un avertissement si le local manque | ✅ |
| SHAP local par client, modèle et date d'observation | ❌ |
| Persistance des valeurs SHAP en base | ❌ |

Top 4 des features : `price_sensitivity_score` (37 %), `loyalty_score` (36 %), `service_sensitivity_score` (7 %), `customer_segment` (6 %).

---

## 4. Rétention : file prioritaire et recommandations — 80 %

**Fichiers :** `src/churn_retention_ai_agents/retention/priority.py`, `retention/strategy.py`, pipelines associés

| Élément | État |
| --- | --- |
| Score de priorité combinant risque, valeur client et signaux métier | ✅ |
| File de 500 clients prioritaires (CSV + table PostgreSQL) | ✅ |
| Recommandations : canal, justification, prochaine action, message | ✅ |
| Approbation humaine obligatoire pour les emails (`require_human_email_approval`) | ✅ en configuration |
| Boucle de retour (action réalisée → client retenu ?) exploitée pour apprendre | ❌ la table `fact_retention_action` existe mais n'alimente rien |
| Mesure d'uplift, ou ciblage des clients sur lesquels l'action a un effet | ❌ |

---

## 5. RAG stratégie marketing — 65 %

**Fichiers :** `src/churn_retention_ai_agents/rag/`, `data/docs/strategy_marketing/`

| Élément | État |
| --- | --- |
| Corpus de 7 fiches métier : prix, service, paiement, renouvellement, digital, sinistre, haute valeur | ✅ |
| Index hybride TF-IDF + n-grammes de caractères mis en cache | ✅ |
| RAG correctif : réécriture de la requête si le score est faible, statut renvoyé | ✅ |
| Réponse « aucune procédure trouvée » sous un seuil de confiance | ✅ |
| Embeddings sémantiques et base vectorielle | ❌ clés Pinecone, Google et HF prévues dans `.env.example` mais inutilisées |
| Corpus représentatif (volume, versions, sources réelles) | ❌ |

Évaluation : Recall@5 = 1,0, MRR = 1,0, mais Precision@5 = 0,25. Avec 7 documents, retrouver le bon est facile ; le score ne dit pas grand-chose sur un vrai corpus.

---

## 6. Agents et orchestration — 70 %

**Fichiers :** `src/churn_retention_ai_agents/agents/`, `crews/retention_crew.py`, `tools/`, `schemas/`

| Élément | État |
| --- | --- |
| `SupervisorAgent` avec `RoutingDecision` et `IntentType` typés | ✅ |
| 8 agents spécialisés, tous renvoient un `AgentResponse` commun | ✅ |
| Routage LLM (Groq ou OpenAI) avec repli déterministe | ✅ |
| Garde-fous SQL : lecture seule, une seule requête, allowlist, paramètres, timeout, limite de lignes | ✅ |
| Orchestrateur CrewAI séquentiel (`Agent`, `Task`, `Crew`, `kickoff`) avec repli `deterministic_fallback` | 🟡 CrewAI construit le plan, mais les tools Churn Retention AI Agents ne sont pas des tools CrewAI natifs |
| Prompts versionnés (`src/churn_retention_ai_agents/prompts/*.md`) | 🟡 6 fichiers présents, aucun chargé par le code |
| Mémoire conversationnelle et multi-tours | ❌ |
| Traçage LLM (tokens, coût, Langfuse) | ❌ variables prévues, non branchées |

---

## 7. API FastAPI — 75 %

**Fichier :** `src/churn_retention_ai_agents/api/app.py`

| Élément | État |
| --- | --- |
| 7 endpoints : `/health`, `/health/live`, `/health/ready`, `/chat`, `/customers/{id}/profile`, `/rag/search`, `/sql/query` | ✅ |
| Readiness réelle : PostgreSQL, corpus RAG, CrewAI, mode de scoring | ✅ |
| CORS en allowlist, erreurs publiques nettoyées | ✅ |
| `/sql/query` désactivé par défaut | ✅ |
| Authentification, autorisation, rate limiting, journal d'audit | ❌ |
| Image Docker de l'API | ❌ seul PostgreSQL est conteneurisé |

---

## 8. Interface web — 65 %

**Fichiers :** `app/`

| Élément | État |
| --- | --- |
| Console React : chat, tableaux SQL, graphiques, suivi d'activité des agents, état de l'API | ✅ |
| Client API typé (`api.ts`), URL configurable via `VITE_CHURN_RETENTION_AI_AGENTS_API_BASE_URL` | ✅ |
| Build Vite + vérification TypeScript (`npm run build`) | ✅ |
| `make app` | ❌ lance `python -m http.server` sur `app/`, qui sert `/src/main.tsx` sans compilation. La page ne peut pas fonctionner |
| Ports cohérents | ❌ README : 5173 (Vite), Makefile : 5500 |
| Découpage en composants | 🟡 `App.tsx` fait 987 lignes |
| `sample-data.ts` | 🟡 115 lignes importées nulle part (code mort) |
| Tests front | ❌ |

---

## 9. Évaluation agentique — 55 %

**Fichiers :** `src/churn_retention_ai_agents/evaluation/agentic/`, `evaluation/run_evaluation.py`, `evaluation/datasets/`

| Élément | État |
| --- | --- |
| 5 jeux de cas : routage, churn, RAG, robustesse, bout en bout | ✅ |
| Métriques de routage, tools, RAG (P@K, R@K, MRR, nDCG), groundedness, latence | ✅ |
| Rapport Markdown + JSON | ✅ |
| Items absents déclarés `NOT_AVAILABLE` plutôt qu'inventés | ✅ |
| Section « Churn Model » | ❌ mesure `churn_probability` du générateur, pas les prédictions CatBoost |
| Évaluation avec un vrai LLM ou LLM-as-judge | ❌ fixtures déterministes uniquement |
| Historique des évaluations | ❌ |

Résultats actuels : routage 100 %, F1 de sélection d'agents 0,87, tools 100 %, latence P95 28 ms (sans LLM).

---

## 10. Tests et qualité — 55 %

| Élément | État |
| --- | --- |
| 83 tests (dont paramétrés) : tools agentiques (28), modélisation (15), API (7), RAG (6), config (5)… | ✅ |
| `ruff check .` | ✅ aucune erreur |
| mypy | 🟡 limité aux modules runtime ; dette reconnue sur génération et ETL |
| Exécution des tests | ✅ 83 passés (`poetry run pytest`, ~75 s) |
| Tests d'intégration PostgreSQL réels | 🟡 dépendent d'un service lancé à la main |
| CI (GitHub Actions ou autre) | ❌ |
| Couverture mesurée | ❌ |

---

## 11. MLOps et industrialisation — 20 %

| Élément | État |
| --- | --- |
| MLflow local isolé dans le projet | ✅ |
| Makefile complet : `pipeline`, `start`, `stop`, `status`, `eval-agentic` | ✅ |
| Logs fichiers et PID | ✅ |
| Scoring live servi par un modèle persisté | ❌ |
| Registry et promotion de modèle | ❌ |
| Monitoring du drift en continu et réentraînement planifié | ❌ dashboard ponctuel seulement |
| CI/CD, conteneurisation complète, déploiement | ❌ |
| Gestion des secrets hors `.env` | ❌ |

---

## 12. Documentation — 70 %

| Document | État |
| --- | --- |
| `README.md` | ✅ complet et honnête sur les limites |
| `docs/03`, `docs/04` (architecture et fonctionnement des agents) | ✅ détaillés, plus de 700 lignes chacun |
| `docs/06`, `docs/07` (évaluation, remédiation) | ✅ à jour |
| `docs/02_etat_de_l_art_churn_retention_ai_agents.md` | ❌ obsolète : annonce comme « prochaine étape » la migration du modèle vers PostgreSQL, déjà faite. Ce dossier le remplace |
| `docs/project_structure.md` | 🟡 présente `modeling/` comme une couche de compatibilité, alors que `churn_service.py` y est actif |
| `docs/05_analyse_integration_axa_chat_app.md` | 🟡 contient des chemins absolus de la machine locale et un nom de marque tiers ; à revoir avant publication |
| `docs/note/` | 🟡 notes de travail (choix du nom), à sortir du dépôt ou à archiver |
