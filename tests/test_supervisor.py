from __future__ import annotations

from churn_retention_ai_agents.agentic.conversation import ConversationStore


def test_store_creates_new_conversation_for_unknown_id() -> None:
    conversation = ConversationStore().get("inconnu")
    assert conversation.id != "inconnu"
    assert len(conversation.id) == 32


def test_store_returns_same_conversation() -> None:
    store = ConversationStore()
    first = store.get(None)
    assert store.get(first.id) is first


def test_history_keeps_last_20_exchanges() -> None:
    conversation = ConversationStore().get(None)
    for i in range(25):
        conversation.remember(f"q{i}", f"r{i}")
    assert len(conversation.history) == 40
    assert conversation.history[0] == {"role": "user", "content": "q5"}
    assert conversation.history[-1] == {"role": "assistant", "content": "r24"}
