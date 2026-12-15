# Vision du projet : de la prédiction du churn à l'action de rétention

> Note de cadrage rédigée au lancement du projet (août 2026). Elle décrit l'ambition cible. L'implémentation actuelle tourne en local (PostgreSQL, MLflow, FastAPI) ; Databricks reste la cible d'industrialisation. Voir [docs/etat_de_l_art/](../etat_de_l_art/) pour l'avancement réel.

## Problématique

Un bon modèle de churn identifie des centaines ou des milliers de clients à risque. Si les équipes de rétention ne savent pas **qui contacter en priorité, pourquoi, avec quelle offre, par quel canal et avec quel message**, le modèle n'apporte presque rien.

> **Comment transformer automatiquement les prédictions d'un modèle de churn en actions de rétention personnalisées, prioritaires et directement exploitables par les équipes métier ?**

Le projet ne cherche donc pas seulement à prédire le churn : **il industrialise la décision de rétention qui suit la prédiction.**

La chaîne classique d'un projet data science s'arrête au score :

```text
Données → Feature engineering → Modèle → Score de churn (ex. client A = 87 %)
```

La question métier commence justement là : *que fait-on de ce score ?* La chaîne visée va plus loin :

```text
Données → ML → Priorisation → Raisonnement agentique → Stratégie de rétention → Action → Monitoring
```

Le projet est volontairement indépendant de toute entreprise réelle : il peut être publié, présenté en entretien et transposé à une banque, un assureur ou un opérateur télécom.

---

## 1. Un système d'information assurance synthétique

On simule un véritable SI d'assureur fictif, pas un simple CSV. Les événements qui précèdent une résiliation y sont représentés : échéance de contrat, hausse de prime, sinistre, réclamation, retard de paiement, baisse des interactions, changement de situation, satisfaction, etc.

Modèle en étoile visé (8 à 10 tables) :

| Table | Rôle |
| --- | --- |
| `dim_customer` | identité et profil client |
| `dim_product` | produits d'assurance |
| `fact_policy` | contrats détenus |
| `fact_claims` | sinistres |
| `fact_payments` | paiements et impayés |
| `fact_interactions` | appels, emails, agence, application |
| `fact_marketing_campaigns` | campagnes reçues |
| `fact_customer_service` | demandes et réclamations |
| `fact_quotes` | devis et propositions commerciales |
| `fact_retention_actions` | actions réalisées par l'agent |

```text
                 dim_customer
                      │
                 fact_policy
        ┌─────────────┼──────────────┐
        ▼             ▼              ▼
  fact_claims   fact_payments   fact_interactions
        │                            │
        ▼                            ▼
 customer_feedback          fact_marketing_events
```

## 2. Des données synthétiques avec une logique métier

Faker et NumPy génèrent les données, mais le churn ne doit pas être tiré au hasard (`random.choice([0, 1])`) : le modèle n'apprendrait que du bruit.

La population suit des comportements cohérents. Un client avec plusieurs réclamations, une hausse récente de cotisation, une faible satisfaction, des appels répétés au service client, un paiement rejeté et peu d'ancienneté doit churner nettement plus souvent.

```text
P(churn) = f(ancienneté, augmentation_tarif, nb_reclamations, incidents_paiement,
             satisfaction, engagement_digital, nb_sinistres,
             interactions_service_client, compétitivité_prix, ...) + bruit
```

Le bruit évite un problème trivial ; la logique sous-jacente rend le problème apprenable.

## 3. Le modèle de churn

Une table analytique `customer_360_features` agrège les tables sources :

```text
customer_id, age, customer_tenure, total_premium, number_of_policies,
claims_12m, claim_amount_12m, payment_incidents_6m, complaints_6m,
calls_customer_service_3m, premium_increase_pct, days_since_last_login,
email_open_rate, customer_satisfaction, ...
```

Modèles comparés : régression logistique, Random Forest, LightGBM, XGBoost, CatBoost. MLflow assure le tracking, la comparaison des expériences, les hyperparamètres, les métriques, les artefacts et le model registry.

L'AUC ne suffit pas. Si l'équipe rétention ne peut appeler que **500 clients par jour**, la bonne question est : *parmi ces 500, combien sont réellement à risque ?* Les métriques de référence sont donc :

- Precision@K et Recall@K ;
- Lift@K et lift du premier décile ;
- courbe de gain.

## 4. Le score de priorité

Le client le plus risqué n'est pas forcément le plus important :

| Client | P(churn) | Valeur annuelle |
| --- | --- | --- |
| A | 95 % | 180 € |
| B | 78 % | 4 500 € |

Le client B passe en premier. D'où un **Retention Priority Score** :

```text
Priority Score = churn_probability × customer_lifetime_value × retention_propensity × business_priority
```

Le système expose quatre scores : churn, valeur, propension à être retenu, priorité.

## 5. L'agent de rétention

Pipeline quotidien :

```text
Job planifié → Retention Agent → sélection des clients → Churn Model → Priority Engine
             → Customer 360 → Strategy Engine → LLM → Action recommandée
```

Pour un client donné (`CUST_72839`), l'agent récupère profil, contrats, sinistres, paiements, interactions, réclamations et historique marketing. Il obtient la probabilité de churn, puis cherche **pourquoi** :

```text
Main churn drivers
+22 % premium increase
3 customer-service complaints
2 payment incidents
no mobile-app connection for 71 days
contract renewal in 18 days
```

## 6. Le catalogue de stratégies

Une table `retention_strategy_catalog` décrit les réponses possibles :

```text
strategy_id, segment, churn_reason, customer_value, recommended_channel,
recommended_offer, discount_limit, message_tone, expected_conversion
```

Exemple : motif *hausse de prime* + client *à forte valeur* → *remise de fidélité de 10 %* par *téléphone + email*. L'agent consulte ce catalogue avant de proposer une action.

## 7. La recommandation livrée au métier

```text
CUSTOMER RETENTION ALERT
Customer              Jean Dupont
Churn risk            87 %
Priority              HIGH
Estimated annual value €2,480
Likely churn drivers  • Premium increased by 18 %
                      • 2 complaints in last 90 days
                      • No digital activity for 42 days
Recommended action    Call customer within 24h
Recommended offer     5–10 % loyalty discount
Alternative           Free assistance option for 12 months
Preferred channel     Phone
Suggested message     ...
```

L'équipe reçoit une **décision préparée**, pas seulement un score.

## 8. Validation humaine (human-in-the-loop)

L'agent n'envoie rien seul au départ :

```text
Agent propose → Utilisateur métier : Approve / Modify / Reject → Action
```

Chaque décision est historisée (`agent_recommendation`, `human_decision`, `action_taken`, `customer_response`, `retention_success`) pour mesurer quelles actions fonctionnent vraiment.

## 9. La boucle complète

```text
CUSTOMER DATA → CUSTOMER 360 → CHURN MODEL → PRIORITY ENGINE → RETENTION AGENT
                                                                 │        │
                                                     Customer context  Strategy DB
                                                                 └───┬────┘
                                                                     ▼
                                    LLM reasoning → Recommended action → Human approval
                                    → Customer contact → Outcome → Monitoring
                                                                     │
                                                                     └──► Model / Strategy
```

## 10. Veille concurrentielle (phase avancée)

L'accès à Internet n'a de sens qu'avec un usage métier précis. Un **Competitive Intelligence Agent** pourrait suivre les offres concurrentes, les tendances tarifaires, la réglementation, les nouvelles garanties et les événements du marché, pour enrichir le contexte avant de recommander une stratégie.

## 11. Compétences mobilisées

| Domaine | Contenu |
| --- | --- |
| Data engineering | Databricks / Delta Lake (cible), PostgreSQL (local) |
| Analytics engineering | modèle en étoile, Customer 360 |
| Data science | prédiction du churn |
| MLOps | MLflow, model registry, monitoring |
| Decision science | priorisation, CLV, lift |
| IA générative | raisonnement LLM |
| IA agentique | outils, orchestration, mémoire |
| Marketing | stratégies de rétention |
| Human-in-the-loop | workflow d'approbation |
| Monitoring | métriques métier, ML et agents |

## 12. Feuille de route en 6 phases

1. **Insurance Data Platform** : centaines de milliers de clients synthétiques, modèle en étoile, couches Bronze/Silver/Gold, Customer 360.
2. **Churn Intelligence** : feature engineering, modèle, MLflow, SHAP, calibration, Lift@K, segmentation du risque.
3. **Retention Decision Engine** : CLV, score de priorité, catalogue de stratégies, Next Best Action.
4. **Retention Agent** : interroge les tables, appelle le modèle, analyse le client, consulte les stratégies, rédige la recommandation.
5. **Activation** : emails, scripts d'appel et tâches pour les équipes, avec validation humaine.
6. **Continuous Learning** : monitoring du modèle, efficacité des stratégies, résultats de campagnes, drift, réentraînement.
