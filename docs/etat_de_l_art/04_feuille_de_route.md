# 04 — Feuille de route

Trois paliers. Chaque palier rend le projet présentable à un niveau supérieur.

## Palier 1 — Démo fiable et reproductible (1 à 2 jours)

Objectif : n'importe qui clone le dépôt, lance trois commandes, et tout passe.

| Action | Corrige |
| --- | --- |
| `poetry install`, puis `PYTHON := poetry run python` dans le Makefile | C4 |
| `make app` → `cd app && npm run dev` ; aligner le port dans le README | C4, M3 |
| Ajouter une CI minimale : `ruff` + `pytest` sans PostgreSQL + `npm run build` | I6 |
| Brancher la section « Churn Model » de l'évaluation sur les vraies prédictions CatBoost | C2 |
| Supprimer `sample-data.ts`, archiver `docs/02_…` et `docs/note/` | M1, M4 |

## Palier 2 — MVP crédible (1 à 2 semaines)

Objectif : un modèle défendable et des explications par client.

| Action | Corrige |
| --- | --- |
| Retirer les scores latents des features ; ne garder que des signaux observables | C1 |
| Réentraîner, recalibrer (isotonic ou Platt), choisir un top-K selon la capacité des conseillers | C3 |
| Recharger le modèle depuis MLflow et activer `live_score` dans `ChurnModelService` | I1, I2 |
| Calculer et stocker le SHAP local (table `churn_shap_local` : client, date, modèle, feature, valeur) | I1 |
| Charger les prompts de `src/churn_retention_ai_agents/prompts/` dans les agents LLM | I4 |
| Capturer tokens et coût par requête dans les traces | I8 |
| Ajouter un jeu d'évaluation exécuté avec le vrai LLM, hors CI rapide | I9 |

## Palier 3 — Vers la production (plusieurs semaines)

| Action | Corrige |
| --- | --- |
| Authentification (OIDC / API key), rôles, rate limiting, journal d'audit | I5 |
| Dockerfile API + front, `docker compose up` complet | Industrialisation |
| Registry MLflow avec promotion staging → production | I2 |
| Drift planifié et alerte de réentraînement | Monitoring |
| Exploiter `fact_retention_action` : mesure d'efficacité, puis modèle d'uplift | I7 |
| Tools métier en tools CrewAI natifs (ou abandon de CrewAI si le déterministe suffit) | I3 |
| RAG vectoriel avec embeddings, si le corpus dépasse quelques dizaines de documents | RAG |
| Découper `App.tsx` en composants, ajouter des tests front | M2 |

## Projection d'avancement

| Après | MVP | Production |
| --- | :---: | :---: |
| Aujourd'hui | ~65 % | ~25 % |
| Palier 1 | ~75 % | ~30 % |
| Palier 2 | ~95 % | ~45 % |
| Palier 3 | 100 % | ~80 % |

Les 20 % restants pour la production dépendent du contexte réel : données réelles, conformité RGPD, intégration au SI de l'assureur, validation métier des recommandations.
