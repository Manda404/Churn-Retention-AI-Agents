# Churn Retention AI Agents — État de l'art du projet

> Audit réalisé le 13 décembre 2026 sur la branche `chore/project-local-mlflow` (commit `05a94ba`).
> Il porte sur le code, les configurations, les artefacts générés (`reports/`, `evaluation/reports/`), les notebooks et la documentation existante.
> Le projet s'appelait **RetainFlow** jusqu'au 13 décembre 2026 ; il a été renommé **Churn Retention AI Agents** (package `churn_retention_ai_agents`).

## En une phrase

Churn Retention AI Agents est un **démonstrateur local avancé** : la chaîne complète *données → modèle de churn → explicabilité → priorisation → recommandations → agents → API → interface* existe et tourne de bout en bout, mais le modèle est encore faible, plusieurs briques reposent sur des solutions de repli, et rien n'est prêt pour une mise en production.

**Avancement global estimé : ~65 %** d'un MVP crédible, **~25 %** d'un système en production.

## Tableau d'avancement

| Brique | Avancement | État | Point bloquant principal |
| --- | :---: | --- | --- |
| Données synthétiques + PostgreSQL | 90 % | ✅ Opérationnel | Variables latentes du générateur exposées comme features |
| Pipeline ML (split, drift, leakage, CatBoost, MLflow) | 70 % | 🟡 Fonctionnel, modèle faible | AUC temporelle ≈ 0,62 ; seuil 0,14 → 52 % des clients en alerte |
| Explicabilité SHAP | 45 % | 🟡 Globale uniquement | Pas de SHAP local par client |
| Rétention (file prioritaire + recommandations) | 80 % | ✅ Opérationnel | Règles métier non validées par un expert |
| RAG stratégie marketing | 65 % | 🟡 Local, petit corpus | 7 documents, TF-IDF, pas d'index vectoriel |
| Agents + orchestration CrewAI | 70 % | 🟡 Fonctionnel | CrewAI = plan de contrôle ; exécution réelle déterministe |
| API FastAPI | 75 % | ✅ Local | Ni authentification ni rate limiting |
| Interface React/Vite | 65 % | 🟡 Fonctionnelle en `npm run dev` | Cible `make app` cassée |
| Évaluation agentique | 55 % | 🟡 Fixtures déterministes | La métrique « modèle » mesure le générateur, pas CatBoost |
| Tests + qualité | 60 % | 🟡 83 tests verts, ruff OK | Aucune CI, aucune couverture mesurée |
| MLOps / industrialisation | 20 % | 🔴 Absent | Pas de CI/CD, pas d'artefact modèle servi, pas de monitoring |
| Documentation | 70 % | 🟡 Riche mais en partie obsolète | Plusieurs docs décrivent un état antérieur |

## Contenu du dossier

| Fichier | Contenu |
| --- | --- |
| [01_vue_ensemble.md](01_vue_ensemble.md) | Objectif, périmètre, architecture, stack, historique, chiffres clés |
| [02_avancement_par_brique.md](02_avancement_par_brique.md) | Analyse détaillée de chaque brique : ce qui est fait, ce qui manque, preuves |
| [03_constats_et_risques.md](03_constats_et_risques.md) | Problèmes trouvés pendant l'audit, classés par gravité |
| [04_feuille_de_route.md](04_feuille_de_route.md) | Prochaines étapes priorisées pour passer du démonstrateur au MVP puis à la production |

## Les 5 constats à retenir

1. **Le modèle apprend surtout les variables latentes du générateur.** `price_sensitivity_score` et `loyalty_score` pèsent à elles deux 73 % de l'importance SHAP. Ces scores n'existent pas dans un vrai SI assurance. Les performances mesurées sont donc optimistes sur le fond, et faibles malgré cela.
2. **Les performances du modèle restent modestes.** Validation croisée temporelle : AUC 0,61 à 0,63. Sur le test, au seuil 0,14 : précision 16,5 %, rappel 65,8 %, et 52 % des clients sont alertés pour un taux de churn de 13,1 %.
3. **Le rapport d'évaluation agentique affiche une AUC de 0,805 qui n'est pas celle du modèle.** Elle est calculée sur la colonne `churn_probability` de `churn_label.csv`, c'est-à-dire la probabilité synthétique utilisée pour générer les labels.
4. **Le scoring « live » et le SHAP local sont annoncés mais pas branchés.** Le service renvoie honnêtement `persisted` ou `unavailable` : c'est bien conçu, mais la fonctionnalité n'existe pas encore.
5. **La démo reste fragile à lancer.** Aucune CI, et la cible `make app` sert des fichiers TSX bruts. (L'environnement Poetry manquant a été réinstallé lors du renommage : les 83 tests passent.)
