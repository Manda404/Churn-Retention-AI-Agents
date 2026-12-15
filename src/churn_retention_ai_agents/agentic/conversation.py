"""Conversation memory: history and what is on screen, so "the third one" and "her" can be resolved."""

from __future__ import annotations

import threading
import uuid
from dataclasses import asdict, dataclass, field
from typing import Any

MAX_EXCHANGES = 20


@dataclass
class ConversationState:
    last_list: list[dict[str, Any]] = field(default_factory=list)  # [{"rank", "customer_id", "name"}]
    current: dict[str, str] | None = None  # {"customer_id", "name"}

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class Conversation:
    id: str
    history: list[dict[str, str]] = field(default_factory=list)
    state: ConversationState = field(default_factory=ConversationState)
    # One turn at a time: a stopped turn ends (at its next step) before the next question starts.
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False, compare=False)

    def remember(self, question: str, answer: str) -> None:
        self.history += [{"role": "user", "content": question}, {"role": "assistant", "content": answer}]
        del self.history[: -2 * MAX_EXCHANGES]


class ConversationStore:
    # shortcut: perdu au redémarrage de l'API, passer à une table Postgres si on veut garder l'historique
    def __init__(self) -> None:
        self._conversations: dict[str, Conversation] = {}
        self._lock = threading.Lock()

    def get(self, conversation_id: str | None) -> Conversation:
        """Return the conversation, or a new one when the id is unknown (e.g. after an API restart)."""
        with self._lock:
            if conversation_id and conversation_id in self._conversations:
                return self._conversations[conversation_id]
            conversation = Conversation(uuid.uuid4().hex)
            self._conversations[conversation.id] = conversation
            return conversation
