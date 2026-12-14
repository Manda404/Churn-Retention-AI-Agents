"""Trainable model classes and model-facing helpers."""

from churn_retention_ai_agents.models.catboost_churn import (
    ChurnModelTrainer,
    build_shap_summary,
    predict_positive_class_probability,
    shap_version,
)
from churn_retention_ai_agents.models.optimization import CatBoostSearchSpace, default_search_space

__all__ = [
    "CatBoostSearchSpace",
    "ChurnModelTrainer",
    "build_shap_summary",
    "default_search_space",
    "predict_positive_class_probability",
    "shap_version",
]
