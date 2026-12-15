CHURN_RETENTION_AI_AGENTS AGENT EVALUATION
===========================

Supervisor routing
------------------
checked live by evaluation/live_conversation_check.py (Anthropic key required)

RAG
---
Precision At 5                   0.25
Recall At 5                      1.0
Hit Rate At 5                    1.0
Mrr                              1.0
Ndcg                             1.0
Context Precision                0.25
Context Recall                   1.0

Churn Model
-----------
Status                           AVAILABLE
Rows                             60000
Roc Auc                          0.8051
Pr Auc                           0.3847
Precision                        0.2955
Recall                           0.0515
F1                               0.0877
Log Loss                         0.354
Brier Score                      0.1051
Confusion Matrix                 [[51710, 906], [7004, 380]]
Recall At Top 10 Pct             0.1884
Lift At Top 10 Pct               1.8838

Audit Missing Items
-------------------
- Customer-level SHAP values aligned by observation/model version
- LLM token usage/cost capture
- Persistent conversations (in memory today)
