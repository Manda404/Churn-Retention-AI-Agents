"""Evaluation metrics and diagnostic plots."""

from churn_retention_ai_agents.evaluation.drift import (
    DriftAnalyzer,
    DriftDashboardBuilder,
    DriftThresholds,
)
from churn_retention_ai_agents.evaluation.leakage import DataLeakageAuditor, LeakageFinding
from churn_retention_ai_agents.evaluation.metrics import (
    BinaryClassifierEvaluator,
    ConfusionMatrixReporter,
    ThresholdTradeoffAnalyzer,
)
from churn_retention_ai_agents.evaluation.visualization import ClassDistributionPlotter

__all__ = [
    "BinaryClassifierEvaluator",
    "ClassDistributionPlotter",
    "ConfusionMatrixReporter",
    "ThresholdTradeoffAnalyzer",
    "DriftAnalyzer",
    "DriftDashboardBuilder",
    "DriftThresholds",
    "DataLeakageAuditor",
    "LeakageFinding",
]
