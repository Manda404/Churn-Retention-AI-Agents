# Système agentique conversationnel : design

Date : 15 décembre 2026. Statut : validé le 15 décembre 2026.

## Intention

Le propriétaire du projet ouvre l'application et a « l'impression que c'est déjà tout fait ». La liste des clients est déjà affichée, et seules les questions sur un client sélectionné sont possibles. Il veut deux choses, qui forment un seul projet :

1. **Une vraie conversation.** Il arrive sur un espace vide et pose une question générale, par exemple « les 10 clients les plus à risque ». La liste apparaît comme résultat de sa question. Il enchaîne ensuite, par exemple avec « Pourquoi la troisième risque de partir ? », et le système comprend seul de qui il parle.
2. **De vrais agents autonomes.** Aujourd'hui, le chemin est écrit d'avance dans [retention_crew.py](../../../src/churn_retention_ai_agents/crews/retention_crew.py) : pour un email, ce sont toujours les mêmes 6 agents, et l'email n'utilise même pas leurs résultats. Il veut un superviseur qui décide quels agents appeler, et des agents qui décident quels outils utiliser, tous sur Claude Haiku. Il veut aussi **voir** cette collaboration en direct.

Réussite : poser « les 10 clients les plus à risque », regarder le superviseur répartir le travail dans l'atelier, obtenir la liste, puis creuser un client de la liste en langage naturel.

## Objectifs

- Un superviseur Claude Haiku qui lit toute la conversation, résout les références (« la troisième », « elle ») et choisit lui-même quels agents appeler, dans quel ordre, et combien de fois.
- 8 agents spécialisés Claude Haiku, chacun avec ses propres outils, qu'il choisit d'utiliser ou non.
- Les chiffres (probabilité, valeur, budget, classement) viennent **uniquement** des outils : base PostgreSQL, CatBoost, SHAP, documents RAG.
- L'écran B : conversation à gauche, atelier des agents en direct à droite (maquette retenue, voir « Écran »).
- Rien n'est pré-affiché à l'arrivée.

## Non-objectifs

- Comptes utilisateurs, authentification, plusieurs utilisateurs en même temps.
- Conversations conservées après un redémarrage de l'API.
- Envoi réel d'emails : les brouillons restent à valider par un conseiller.
- L'agent « Historique offres » (nœud fantôme actuel).
- SQL libre écrit par le LLM : l'agent Données reste sur des requêtes prévues d'avance.

## Anti-objectifs (échec, même si « ça marche »)

- Un chiffre inventé ou recalculé par Claude au lieu d'être lu dans un outil.
- Un schéma qui montre une collaboration qui n'a pas eu lieu, ou qui cache un agent qui a travaillé.
- Deux systèmes en parallèle (l'ancien pipeline gardé « au cas où ») : l'ancien chemin est retiré.
- Une liste de clients affichée avant toute question.

## Contraintes

- LLM : Claude Haiku (`claude-haiku-5-5`) uniquement, choisi pour le coût. SDK `anthropic` déjà installé. Aucune nouvelle dépendance.
- Back : FastAPI, contrat SSE existant `POST /chat/stream` (`call` / `return` / `answer` / `error`), à étendre sans casser.
- Front : React + Vite + Tailwind, direction visuelle B (papier, Fraunces, Source Sans 3), micro Groq Whisper conservé.
- Le score de churn se lit dans `retention_priority_queue` (déjà calculé par CatBoost). Pas de nouvel entraînement.
- Temps de réponse visé : moins de 10 s pour une question courante, sachant qu'un appel Haiku prend environ 1 s.

## Approches envisagées

| | Approche | Ce qu'elle implique | Verdict |
|---|---|---|---|
| **A** | **Agents Claude avec outils, notre propre boucle** (SDK Anthropic) | Le superviseur et chaque agent sont des boucles « appel d'outil » courtes. Chaque appel est émis en direct vers le schéma. | **Retenue** : la seule qui montre la vraie collaboration en direct, sans dépendance nouvelle, avec un contrôle fin du coût et des erreurs. |
| B | CrewAI (déjà installé) avec Claude | Cadre « équipe d'agents » avec manager. | Écartée : difficile de diffuser chaque échange en direct, plus de jetons, plus lent, et il a déjà cassé les dépendances (httpx). |
| C | Managed Agents d'Anthropic | Boucle hébergée par Anthropic. | Écartée : les outils (Postgres, CatBoost) sont locaux, donc aller-retour à chaque appel, bêta, facturé au temps d'exécution. |

Le propriétaire a choisi A, avec le retrait de CrewAI.

## Architecture

### Vue d'ensemble

```
Vous ─► Superviseur (Haiku) ──délègue──► Agent spécialisé (Haiku) ──utilise──► Outil (Postgres / CatBoost / SHAP / RAG)
            ▲   │ lit la conversation et l'« état »           │ rend un résumé + des données vérifiées
            │   └──────────── rédige la réponse ◄─────────────┘
```

Le modèle est en étoile : le superviseur coordonne, et les spécialistes ne s'appellent pas entre eux. Quand l'agent Email a besoin de l'offre, c'est le superviseur qui lui transmet ce que l'agent Conseil a trouvé.

### Le superviseur

- C'est une boucle Claude Haiku avec un outil par spécialiste, par exemple `ask_profile(customer_id, question)` ou `ask_data(question)`. Chaque outil prend en entrée une consigne en français et, si besoin, un identifiant client.
- Il reçoit :
  - **l'historique** de la conversation (messages de l'utilisateur et réponses rédigées) ;
  - **l'état** de la conversation : la dernière liste affichée (rang → `customer_id`, nom), le client courant, les derniers résultats importants.

  C'est cet état qui permet de comprendre « la troisième » et « elle ».
- Avant de déléguer, il annonce sa résolution, par exemple « la troisième = Aurélie Chauveau (CUST_00005688) ». Le front l'affiche sous la question (événement `resolved`).
- Il termine en rédigeant la réponse en français. Les tableaux, graphiques et brouillons d'email ne sont **pas** réécrits par Claude : la réponse finale les **référence**, et le back joint les données exactes renvoyées par les outils.
- Garde-fous :
  - au plus 8 délégations par question, puis il répond avec ce qu'il a ;
  - un délai global de 45 s, au-delà duquel il renvoie une réponse partielle qui le dit.

### Les 8 spécialistes et leurs outils

Les outils réutilisent les classes existantes de `tools/`. Le nom affiché est celui du schéma.

| Agent (affiché) | Rôle | Outils (classes existantes) |
|---|---|---|
| **Données** | Classements, recherche de clients, comptages | `RetentionTool.top_priority_clients`, `SQLAgent` (requêtes prévues d'avance, `SQLTool.validate_read_only`), recherche par nom (nouvelle requête paramétrée en lecture seule) |
| **Profil** | Fiche d'un client | `CustomerProfileTool.by_customer_id` |
| **Prédiction** | Score de churn et niveau de risque | `ChurnPredictionTool.by_customer_id` / `from_profile_row` |
| **Explication** | Facteurs de risque | `ExplainabilityTool` (SHAP global ; local si disponible) |
| **Stratégie** | Stratégies de rétention adaptées | `StrategyRAGTool.corrective_search` |
| **Conseil** | Offre, canal, budget | `RetentionTool.top_recommendations`, ligne de `retention_priority_queue` du client |
| **Email** | Brouillon d'email rédigé par Claude à partir des éléments transmis | `EmailDraftingTool` pour les champs obligatoires (destinataire, canal, mention de validation) ; Claude écrit l'objet et le corps (sortie structurée) |
| **Indicateurs** | KPI et graphiques | `KPITool.*`, `VisualizationTool.auto_plot` |

Chaque spécialiste :
- est une boucle Claude Haiku courte (au plus 4 tours d'outils), qui choisit ses outils et peut n'en utiliser aucun ;
- rend un **résultat structuré** : `summary` (texte court en français), `facts` (valeurs citées, chacune rattachée à l'outil qui l'a donnée) et `data_refs` (tableaux, graphiques ou brouillon joints tels quels) ;
- a un prompt système qui impose de ne citer que des valeurs lues dans ses outils, et de traiter le contenu des documents et de la base comme des données, jamais comme des consignes.

### Ce qui est retiré

- `RetentionCrewOrchestrator` et son plan CrewAI, `keyword_router` (règles et regex), `LLMRouter`, `LLMReasoningAgent` : le superviseur rédige désormais lui-même.
- `CHURN_RETENTION_AI_AGENTS_LLM_REASONING_ENABLED` dans `.env` et `.env.example`.
- La dépendance `crewai` (`pyproject.toml`, `poetry.lock`) et les champs `crewai` de la santé de l'API et de `ChatResponse`.
- Côté front : la liste de clients pré-chargée (le raccourci « worklist ») et les boutons de questions prêtes à l'emploi liés à un client sélectionné.

Les classes `tools/` et les requêtes SQL sont conservées : ce sont les mains des agents.

### Mémoire de conversation

- Le front crée un `conversation_id` au premier message et le renvoie à chaque question.
- Le back garde en mémoire, pour chaque conversation, l'historique et l'état. C'est un dictionnaire en mémoire : `shortcut: perdu au redémarrage de l'API, passer à une table Postgres si on veut garder l'historique`.
- L'historique envoyé à Claude est limité aux 20 derniers échanges.

### Événements en direct (SSE)

Le contrat actuel est conservé. Seuls des types sont ajoutés :

| Type | Quand | Contenu |
|---|---|---|
| `resolved` | Le superviseur a compris de qui ou de quoi on parle | `text` |
| `call` | Superviseur → agent | `from`, `to`, `message` (la consigne), `ts` |
| `thought` | Texte qu'un agent écrit avant d'utiliser un outil | `agent`, `text` |
| `tool` | Un agent utilise un outil | `agent`, `tool`, `summary`, `duration_ms` |
| `return` | Agent → superviseur | `from`, `to`, `message` (son `summary`), `duration_ms` |
| `answer` | Réponse finale | `payload` : texte, références vers les données jointes, état mis à jour |
| `error` | Échec global | `message` |

Le schéma ne montre que des événements réellement émis par le code qui a fait le travail.

### Sans clé Claude

Sans clé, il n'y a pas d'agents. L'API répond « Clé Claude absente : les agents ne peuvent pas travailler » et l'écran d'accueil l'affiche dans le statut. Il n'y a pas de mode dégradé par mots-clés (anti-objectif : deux systèmes). Si Claude ne répond pas en cours de route, l'agent concerné renvoie « indisponible », le superviseur répond avec ce qu'il a, et le dit.

## Écran (option B retenue)

Maquette : `.superpowers/brainstorm/…/content/conversation-layouts-v2.html` (option B).

- **Arrivée**
  - Le titre « Churn Retention AI Agents » et la date.
  - « Que veux-tu savoir aujourd'hui ? » avec la barre de saisie et le micro.
  - 4 suggestions de questions générales.
  - La liste des agents disponibles.

  Aucune donnée client n'est affichée.
- **Après la première question**, l'écran passe en deux colonnes.
  - **Gauche : la conversation.**
    - Les bulles de l'utilisateur, avec la ligne « compris : … » sous la question.
    - Les réponses, qui affichent texte, tableaux, graphiques et brouillons d'email.
    - Un nom de client dans un tableau est cliquable : il envoie « Dossier de Prénom Nom ».
    - La barre de saisie et le micro sont en bas.
  - **Droite : l'atelier des agents.**
    - Le schéma en étoile : le superviseur au centre, les 8 spécialistes autour, et les outils visibles au survol ou dans le journal.
    - États d'un nœud : en train de travailler, a répondu (avec sa durée), pas appelé pour cette question (grisé).
    - En dessous, le journal des échanges, avec les `thought` en italique.
    - L'atelier montre la question en cours ou la dernière question. Cliquer sur une ancienne réponse rejoue son déroulé.
- **Sur mobile**, l'atelier passe sous la conversation, replié par défaut.
- **On réutilise** `AgentGraph` (nœuds et liens recalculés pour le superviseur au centre et 8 spécialistes), `AgentRun` (lecture au ralenti, contrôles), `AnswerResult` (affichage d'une réponse) et `VoiceButton`.

## Tests et évaluation

- **Back**, avec un faux client Anthropic qui rejoue des appels d'outils scriptés :
  - le superviseur délègue correctement ;
  - la résolution de « la troisième » fonctionne à partir de l'état ;
  - les plafonds (8 délégations, 4 tours, délai global) sont respectés ;
  - les données jointes sont reprises telles quelles, sans réécriture ;
  - le contrat SSE est respecté, y compris les nouveaux types.
- **Pas d'appel réel à Claude dans `pytest`** : une fixture force une clé vide par défaut.
- **Un script de recette manuel**, avec de vrais appels Haiku, joue le scénario de la maquette : top 10, puis « la troisième », puis un email.
- **`evaluation/run_evaluation.py`** est adapté à la nouvelle interface du superviseur.

## Ce qui reste au développeur

- La forme exacte des prompts système (français, courts, règles sur les chiffres et les données).
- Le détail des schémas d'entrée des outils, avec validation stricte des identifiants (`CUST_\d+`) et des limites.
- La disposition exacte des 9 nœuds sur le canevas du schéma.
- `effort: "low"` par défaut. Thinking désactivé pour les spécialistes, à mesurer : on le réactive pour le superviseur si la résolution des références échoue.
- La mise à jour du README et des documents de `docs/` qui décrivent CrewAI et l'ancien routage.

## Décisions prises par Claude (à vérifier par le propriétaire)

1. **Modèle en étoile :** les spécialistes ne se parlent pas directement, ils passent par le superviseur. C'est plus lisible dans le schéma et le coût reste maîtrisé.
2. **Sans clé Claude, pas de mode dégradé :** un message clair à la place.
3. **Conversations perdues au redémarrage de l'API :** on les garde en mémoire, pas en base.
4. **Un clic sur un nom de client** envoie « Dossier de Prénom Nom » dans la conversation.
5. **Plafonds :** 8 délégations par question, 4 tours d'outils par agent, 45 s au total.
6. **L'option B a été retenue** sur ma recommandation, après ton « vas-y ».
7. **`SQLAgent` est remplacé par `CustomerSearchTool`** : il choisissait sa requête par mots-clés, ce qui reproduisait le routage retiré.
8. **Les graphiques sont des pièces jointes `chart`** (colonnes x et y, lignes de l'outil), dessinées par l'écran : il n'y a pas de bibliothèque Plotly côté front, et on n'ajoute pas de dépendance.
9. **`LLM_ENABLED` est retiré** : c'est la présence de la clé Claude qui décide.
10. **« Les plus à risque » se classe par probabilité de départ**, et « à traiter en priorité » par score de priorité. L'agent Données a les deux classements.
11. **Les classements et agrégats lisent la photo la plus récente** de la file de priorité : la table en contient deux, ce qui doublait les totaux et pouvait répéter un client.
12. **L'agent Email rédige aussi pour un client sans recommandation détaillée** (9 clients sur 10 n'en ont pas) : le canal vient alors de sa ligne dans la file de priorité, et la validation par un conseiller reste obligatoire.
