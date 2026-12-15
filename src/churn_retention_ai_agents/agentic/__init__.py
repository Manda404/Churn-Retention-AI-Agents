"""Agentic system: a Claude supervisor delegating to eight Claude specialists with tools."""

from churn_retention_ai_agents.agentic.conversation import Conversation, ConversationStore
from churn_retention_ai_agents.agentic.core import Attachment, make_client
from churn_retention_ai_agents.agentic.specialists import Toolbox, build_specialists
from churn_retention_ai_agents.agentic.supervisor import ClaudeUnavailable, Supervisor, TurnResult

__all__ = [
    "Attachment",
    "ClaudeUnavailable",
    "Conversation",
    "ConversationStore",
    "Supervisor",
    "Toolbox",
    "TurnResult",
    "build_specialists",
    "make_client",
]
