<h1 align="center">Churn Retention AI Agents</h1>

<p align="center"><strong>Une équipe d'agents Claude qui aide un conseiller à repérer les clients sur le départ, comprendre pourquoi, et agir.</strong></p>

<p align="center">
  <img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white">
  <img alt="React 18" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white">
  <img alt="CatBoost" src="https://img.shields.io/badge/CatBoost-FFCC00?logoColor=black">
  <img alt="SHAP" src="https://img.shields.io/badge/SHAP-explicabilit%C3%A9-8A2BE2">
  <img alt="MLflow" src="https://img.shields.io/badge/MLflow-0194E2?logo=mlflow&logoColor=white">
  <img alt="Claude Haiku" src="https://img.shields.io/badge/Claude-Haiku-D97757?logo=anthropic&logoColor=white">
</p>

Churn Retention AI Agents est un projet data science et agentique autour d'une question métier simple :

> Quels clients risquent de résilier leur contrat d'assurance, pourquoi, et quelles actions concrètes un conseiller peut-il engager pour les retenir ?

Le projet met en place une chaîne complète : une base PostgreSQL locale, un modèle de churn, de l'explicabilité, des recommandations de rétention et une interface agentique pour interroger le système en langage naturel.

L'objectif n'est pas seulement de produire un score. L'objectif est d'aider un conseiller, un gestionnaire ou une équipe métier à comprendre les clients prioritaires, à justifier les décisions et à choisir une action adaptée.

### Accueil

![Accueil : la question à poser, des exemples, les conversations à reprendre et l'équipe d'agents](docs/assets/app-accueil.png)

### Une question et son déroulé

![La réponse avec ses sources et sa fiabilité, et l'atelier des agents ouvert sur le graphe des échanges](docs/assets/app-conversation-atelier.png)

### En direct (mode démo)

![Une question posée en mode démo : les agents travaillent en direct dans l'atelier, puis la réponse arrive avec ses sources](docs/assets/app-demo.gif)

## Présentation Du Projet

Churn Retention AI Agents est une plateforme analytique et agentique pour la rétention client dans l'assurance. Elle simule un système d'information assurance complet, entraîne un modèle de prédiction du churn, explique les facteurs de risque avec SHAP, construit une file de clients prioritaires et expose le tout dans une interface web locale pilotée par une API FastAPI.

Le projet couvre le cycle complet d'un cas d'usage data science métier :

- génération d'un dataset assurance réaliste ;
- chargement des données dans PostgreSQL ;
- construction d'un snapshot analytique client 360 ;
- entraînement d'un modèle CatBoost pour prédire le churn ;
- suivi des expériences avec MLflow ;
- analyse du drift et du data leakage ;
- génération d'explications SHAP ;
- priorisation des clients à contacter ;
- recommandation d'actions de rétention ;
- interrogation du système avec des agents SQL, KPI, RAG, visualisation et email.

Churn Retention AI Agents est donc à la fois un projet machine learning, un socle data engineering local, et une première version d'assistant métier capable de transformer des prédictions en décisions actionnables.

## État Actuel

Churn Retention AI Agents fonctionne aujourd'hui comme une plateforme locale de démonstration avancée. Les pipelines data, le modèle CatBoost, les tables de priorité, le RAG local, l'API FastAPI et l'interface React/Vite sont présents et testés.

Quelques limites sont assumées explicitement :

- le scoring churn servi par les agents s'appuie sur les prédictions batch persistées dans PostgreSQL ;
- le scoring live CatBoost existe comme frontière de service, mais reste indisponible tant que les artefacts modèle et preprocessing ne sont pas persistés ;
- les explications SHAP exposées sont globales ou indisponibles ; elles ne sont pas présentées comme des explications locales client si les valeurs locales manquent ;
- un superviseur Claude Haiku décide quels agents appeler ; chaque agent Claude choisit ses outils, et tous les chiffres viennent de ces outils (PostgreSQL, CatBoost, SHAP, RAG), jamais du LLM ;
- l'API est prévue pour un usage local de développement, pas pour une exposition publique sans authentification, autorisation et rate limiting.

## Problématique

Dans une compagnie d'assurance, une résiliation est rarement causée par un seul événement. Elle peut venir d'une hausse de prime, d'un sinistre mal vécu, d'un paiement rejeté, d'une faible interaction avec l'agence, d'une pression concurrentielle ou d'un manque de réponse commerciale.

Churn Retention AI Agents cherche donc à répondre à ces questions :

- quels clients présentent le plus fort risque de churn ;
- quels signaux expliquent ce risque ;
- quelles agences, régions ou segments sont les plus exposés ;
- quelles actions de rétention sont les plus pertinentes ;
- comment rendre les résultats compréhensibles pour un utilisateur métier.

## Vision Du Projet

Un utilisateur métier doit pouvoir poser une question naturelle, par exemple :

```text
Quels sont les 5 clients à contacter en urgence et pourquoi ?
```

Churn Retention AI Agents doit alors :

1. comprendre l'intention de la question ;
2. interroger PostgreSQL si des données sont nécessaires ;
3. récupérer les clients prioritaires ;
4. exploiter les prédictions du modèle de churn ;
5. ajouter les explications SHAP disponibles ;
6. consulter les documents de stratégie marketing si besoin ;
7. retourner une réponse claire, avec tableau, graphique ou brouillon d'email.

## Ce Que Contient Churn Retention AI Agents

**Une base de données assurance**

La base PostgreSQL locale représente un système d'information assurance centré sur la France : clients, agences, conseillers, contrats, produits, paiements, sinistres, interactions, campagnes marketing, devis concurrents et actions de rétention.

**Un modèle de churn**

Le modèle actuel utilise CatBoost. Le pipeline prend en compte le split temporel, le drift, le data leakage, le preprocessing, le feature engineering, l'entraînement, l'évaluation, le seuil de décision et le suivi MLflow.

**Une couche d'explicabilité**

Les rapports SHAP permettent d'expliquer les facteurs qui influencent les prédictions. L'idée est de répondre à la question : pourquoi ce client est-il considéré à risque ?

**Des recommandations métier**

Churn Retention AI Agents construit une file de clients prioritaires et propose des actions de rétention lisibles : canal recommandé, justification, prochaine action et brouillon de message.

**Des agents**

La couche agentique transforme le projet en assistant interactif. Les agents peuvent interroger SQL, produire des KPI, rechercher dans les documents marketing, générer des graphiques, expliquer une prédiction ou rédiger un email.

Le conseiller converse avec un superviseur Claude Haiku. Celui-ci lit la conversation, comprend de qui l'on parle (« la troisième », « elle »), délègue à 8 agents spécialisés Claude Haiku, puis rédige la réponse. Chaque agent choisit ses outils parmi les outils déterministes du projet : SQL en lecture seule, scores CatBoost persistés, SHAP, RAG, recommandations et brouillons d'email. Les tableaux, graphiques et brouillons sont joints tels que les outils les renvoient. L'interface montre la collaboration en direct.

## Architecture

```mermaid
flowchart LR
  U[Conseiller] --> UI[Interface web : conversation + atelier des agents]
  UI -->|SSE /chat/stream| API[FastAPI]
  API --> S[Superviseur Claude Haiku]
  S --> D[Données] & P[Profil] & PR[Prédiction] & X[Explication]
  S --> ST[Stratégie] & C[Conseil] & E[Email] & K[Indicateurs]
  D --> RT[RetentionTool / CustomerSearchTool]
  P --> CPT[CustomerProfileTool]
  PR --> CHT[ChurnPredictionTool]
  X --> XT[ExplainabilityTool SHAP]
  ST --> RAGT[StrategyRAGTool]
  C --> RT
  E --> ET[EmailDraftingTool]
  K --> KPIT[KPITool]
  RT & CPT & CHT & KPIT --> PG[(PostgreSQL)]
```

## Pipeline Data Et Machine Learning

```mermaid
flowchart TD
  CFG[Configuration YAML] --> GEN[Synthetic insurance data generator]
  GEN --> CSV[CSV source files]
  CSV --> ETL[CSV ETL pipeline]
  ETL --> PG[(PostgreSQL churn_retention_ai_agents schema)]

  PG --> SNAP[Customer 360 snapshots]
  PG --> LABEL[Churn labels]
  SNAP --> SPLIT[Temporal split]
  LABEL --> SPLIT

  SPLIT --> DRIFT[Drift analysis]
  SPLIT --> LEAK[Data leakage audit]
  DRIFT --> FEAT[Feature selection and preprocessing]
  LEAK --> FEAT

  FEAT --> MODEL[CatBoost churn model]
  MODEL --> PRED[Churn predictions]
  MODEL --> MLFLOW[(MLflow tracking)]
  MODEL --> SHAP[SHAP explainability]

  PRED --> QUEUE[Retention priority queue]
  SHAP --> QUEUE
  QUEUE --> REC[Retention recommendations]

  QUEUE --> API[FastAPI]
  REC --> API
  SHAP --> API
  PG --> API
```

Lecture rapide :

- l'interface web envoie les questions métier à l'API FastAPI ;
- le superviseur Claude Haiku garde la mémoire de la conversation (liste affichée, client en cours) et décide quels agents appeler ;
- chaque agent spécialisé est une courte boucle Claude « appel d'outil » (4 tours au plus) ; le superviseur délègue au plus 8 fois par question, en 45 s au plus ;
- les agents utilisent des tools contrôlés pour interroger PostgreSQL, lire les artefacts SHAP, rechercher dans les documents RAG, recommander une action, générer un email ou produire un graphique ;
- le pipeline data/ML prépare les données, entraîne CatBoost, produit les prédictions et alimente les tables de rétention utilisées par les agents.

## Structure Du Projet

```text
Churn Retention AI Agents/
├── app/                  interface web locale
├── config/               configuration YAML
├── data/                 données raw, processed et documents RAG
├── docs/                 documentation du projet
├── evaluation/           scripts d'évaluation agentique
├── logs/                 logs locaux du projet
├── notebooks/            notebooks étape par étape
├── reports/              tableaux, figures et rapports générés
├── scripts/              scripts utilitaires
├── sql/                  schéma PostgreSQL
├── src/churn_retention_ai_agents/       code Python de production
└── tests/                tests automatisés
```

Les dossiers historiques ou non essentiels ont été retirés afin de garder une architecture plus claire.

Dans `src/churn_retention_ai_agents`, les sous-modules importants sont :

- `agentic/` : superviseur Claude, 8 agents spécialisés, boucle d'outils et mémoire de conversation ;
- `agents/` : agents des points d'API directs (profil client, recherche RAG) ;
- `tools/` : frontières contrôlées vers SQL, RAG, SHAP, visualisation, email et scoring ;
- `modeling/` : service de prédiction churn et contrat de features ;
- `schemas/` : contrats Pydantic partagés entre agents et API ;
- `retention/` : calculs de priorité et recommandations métier.

## Interface Agentique

Churn Retention AI Agents propose une interface web locale : une conversation en une colonne avec le superviseur, à l'écrit ou à la voix.

- **En direct** : sous chaque question, une pastille donne l'étape en cours, le nombre de réponses et le temps écoulé ; une frise montre chaque étape (compréhension, chaque agent appelé, rédaction). La réponse s'écrit au fur et à mesure. « Arrêter » annule vraiment le travail des agents ; « Suivre les agents en direct » ouvre l'atelier.
- **Pied de réponse** : chaque réponse terminée, même ancienne, indique les agents qui ont travaillé (durée, ou erreur en rouge) et propose « Voir le déroulé ».
- **Atelier des agents** : un panneau latéral (ou une pop-up) avec le graphe des échanges entre le superviseur et les 8 agents, la chronologie (où passe le temps), le journal et un inspecteur (ce que chaque agent a reçu et renvoyé). Il se rejoue étape par étape.
- **Sources et fiabilité** : chaque chiffre repris d'un agent est souligné ; un clic ouvre l'agent qui l'a produit. Un encadré dit pour chaque information si elle est fiable, à vérifier ou indisponible.
- **Erreurs** : un agent qui échoue est relancé ; s'il échoue encore, la réponse est livrée incomplète, avec ce qui manque et un bouton pour réessayer.
- **Pièces jointes** : tableaux de clients, graphiques et brouillons d'email tels que les outils les renvoient.
- **Historique** : les conversations sont gardées dans le navigateur ; on peut en commencer une nouvelle ou revenir à une ancienne.

## Agents Créés

Le superviseur et les 8 agents tournent sur Claude Haiku (`claude-haiku-5-5`). Les agents ne se parlent pas directement : tout passe par le superviseur, qui transmet par exemple l'offre trouvée par Conseil à l'agent Email.

| Agent | Rôle | Outils |
| --- | --- | --- |
| Superviseur | Lit la conversation, résout « la troisième » ou « elle », délègue, rédige la réponse. | `note_understanding`, un `ask_<agent>` par spécialiste |
| Données | Classements (risque, priorité), recherche par nom/ville/région, comptage. | `top_at_risk`, `top_priority`, `find_customers`, `count_customers` |
| Profil | Fiche d'un client. | `get_profile` |
| Prédiction | Score de churn et niveau de risque. | `get_churn_score` |
| Explication | Facteurs du modèle (SHAP global) et signaux du client. | `global_drivers`, `customer_signals` |
| Stratégie | Fiches de stratégie de rétention (RAG). | `search_strategies` |
| Conseil | Offre, canal, budget, raison. | `get_recommendation` |
| Email | Brouillon rédigé par Claude, à valider par un conseiller. | `get_recommendation`, `save_draft` |
| Indicateurs | KPI et graphiques (dont churn et valeur menacée par segment). | `kpi`, `chart` |

Les conversations sont gardées en mémoire par l'API (20 derniers échanges) : elles sont perdues à son redémarrage.

## API FastAPI

Endpoints principaux :

| Endpoint | Rôle |
| --- | --- |
| `GET /health` | Liveness historique. |
| `GET /health/live` | Vérifie que le processus API répond. |
| `GET /health/ready` | Vérifie les dépendances légères : PostgreSQL, corpus RAG, clé Claude et mode de scoring. |
| `POST /chat` | Un tour de conversation (`message`, `conversation_id`). |
| `POST /chat/stream` | Le même tour en direct (SSE) : `resolved`, `call`, `thought`, `tool`, `return`, puis `answer`. |
| `GET /customers/{customer_id}/profile` | Profil client 360. |
| `POST /rag/search` | Recherche dans le corpus de stratégie marketing. |
| `POST /sql/query` | SQL lecture seule, désactivé par défaut. |

Le endpoint SQL direct reste fermé tant que la variable suivante n'est pas activée :

```bash
CHURN_RETENTION_AI_AGENTS_ENABLE_SQL_ENDPOINT=true
```

Même activé, SQL passe par `SQLTool` : une seule requête, lecture seule, allowlist de tables/schémas, paramètres contrôlés, timeout PostgreSQL et limite de lignes.

## Corrective RAG

Churn Retention AI Agents utilise un RAG local sur le corpus `data/docs/strategy_marketing`. Le retriever commence par rechercher les documents les plus proches de la question utilisateur, puis applique une logique corrective si les résultats sont faibles.

Le workflow est le suivant :

1. recherche initiale avec un index local hybride ;
2. évaluation du score de pertinence ;
3. enrichissement de la requête avec du vocabulaire assurance-rétention si le score est insuffisant ;
4. seconde recherche sur la requête corrigée ;
5. retour des documents avec les métadonnées `retrieval_status`, `corrected`, `original_query` et `corrected_query`.

Le corpus contient des fiches métier structurées pour plusieurs situations de churn : sensibilité prix, insatisfaction service, incidents de paiement, renouvellement proche, réengagement digital, sinistre récent et client haute valeur.

## Configuration LLM Et APIs

Churn Retention AI Agents charge automatiquement les variables présentes dans `.env`. Sans clé Claude, les agents ne peuvent pas travailler : l'interface l'indique, il n'y a pas de mode dégradé.

Variables principales :

```text
LLM_MODEL=claude-haiku-5-5
LLM_TIMEOUT_SECONDS=15
AGENT_TIMEOUT_S=15           # délai maximal d'un agent
AGENT_RETRIES=1              # relances d'un agent qui échoue
AGENT_RETRY_DELAY_S=1        # pause avant une relance
CHAT_TIMEOUT_S=45            # délai maximal d'une question entière
ANTHROPIC_API_KEY=...        # obligatoire : superviseur et agents
GROQ_API_KEY=...             # micro : transcription de la voix (Whisper via Groq)
GROQ_WHISPER_MODEL=whisper-large-v3-turbo
```

Le LLM est Claude Haiku (`claude-haiku-5-5`), choisi pour son coût. Groq ne sert plus qu'à la transcription audio (`POST /audio/transcribe`).

Le LLM ne remplace pas les guardrails du projet : il choisit les agents et les outils, mais les requêtes SQL passent toujours par `SQLTool`, les KPI par `KPITool`, les recommandations par `RetentionTool`, et les visuels par `VisualizationTool`.

## Lancer Le Projet

Installer les dépendances (une seule fois) :

```bash
poetry install
```

Tout démarrer (PostgreSQL, API, interface) :

```bash
make start
```

Ouvrir ensuite http://127.0.0.1:5173. L'interface se recharge toute seule dès qu'un fichier de `app/` est modifié ; ses dépendances npm s'installent automatiquement au premier lancement.

Autres commandes :

```bash
make status        # voir ce qui tourne
make stop          # tout arrêter
make app-stop app  # relancer seulement l'interface
make api-stop api  # relancer seulement l'API (après une modification du backend)
```

Pour une démonstration sans API ni clé Claude, ouvrir http://127.0.0.1:5173/?demo=normal (ou `retry`, `fail`, `timeout`) : l'interface rejoue un scénario enregistré, avec une relance, un agent en échec ou un délai dépassé. N'importe quelle question lance le scénario.

Les journaux sont dans `logs/api.log` et `logs/app.log`. Si le port 5173 est déjà pris, `make app` indique quel processus l'occupe. Les ports se changent avec `make start APP_PORT=5174 API_PORT=8001`.

## Commandes Utiles

Construire ou reconstruire les données :

```bash
poetry run churn-retention-ai-agents-build-data --reset --n-customers 10000
```

Créer le dashboard de drift :

```bash
poetry run churn-retention-ai-agents-drift-dashboard --config config/churn_model.yml
```

Entraîner le modèle :

```bash
poetry run churn-retention-ai-agents-train-churn --config config/churn_model.yml
```

Construire la file de rétention :

```bash
poetry run churn-retention-ai-agents-build-retention-queue --config config/churn_model.yml
```

Générer les recommandations :

```bash
poetry run churn-retention-ai-agents-build-retention-recommendations --config config/churn_model.yml
```

Lancer les contrôles qualité :

```bash
poetry run ruff check .
poetry run pytest
cd app && npm run build
```

Le typage statique est utile sur les modules runtime agentiques, mais le projet contient encore de la dette mypy dans certains modules historiques de génération/ETL :

```bash
poetry run mypy src/churn_retention_ai_agents/agentic src/churn_retention_ai_agents/agents src/churn_retention_ai_agents/modeling src/churn_retention_ai_agents/api src/churn_retention_ai_agents/schemas
```

## MLflow

Churn Retention AI Agents utilise un MLflow local centralisé afin de suivre les expériences, les métriques, les modèles et les artefacts.

La configuration se trouve dans :

```text
config/churn_model.yml
```

## Limites Avant Production

Avant une exposition production, il reste à traiter :

- persister les artefacts CatBoost et preprocessing pour activer le scoring live ;
- produire ou stocker des valeurs SHAP locales par client, modèle et date d'observation ;
- conserver les conversations en base (elles sont en mémoire aujourd'hui) ;
- ajouter authentification, autorisation, audit sécurité et rate limiting ;
- compléter le typage global des modules de génération synthétique, ETL et pipeline ;
- remplacer le RAG local par un index vectoriel si le corpus devient volumineux.
