"""Play a three-turn conversation against the real Claude agents and check each turn.

Needs ANTHROPIC_API_KEY (or .env) and PostgreSQL. Exit codes: 0 all OK, 1 a check failed, 2 no key.
"""

from __future__ import annotations

import sys
import time
from typing import Any

from churn_retention_ai_agents.api.chat_service import NO_KEY_MESSAGE, AgentAPIService
from churn_retention_ai_agents.config import load_churn_model_config


def _attachments(answer: dict[str, Any], kind: str) -> list[dict[str, Any]]:
    return [item for item in answer.get("attachments", []) if item.get("kind") == kind]


def _full_name(row: dict[str, Any]) -> str:
    return f"{row.get('first_name', '')} {row.get('last_name', '')}".strip()


def main() -> int:
    service = AgentAPIService(load_churn_model_config("config/churn_model.yml"))
    if service.supervisor is None:
        print(NO_KEY_MESSAGE)
        return 2

    conversation_id: str | None = None
    third: dict[str, Any] = {}
    results: list[tuple[str, bool, str, float]] = []

    def turn(question: str) -> dict[str, Any]:
        nonlocal conversation_id
        started = time.monotonic()
        answer = service.chat(question, conversation_id)
        elapsed = time.monotonic() - started
        conversation_id = answer["conversation_id"]
        answer["_elapsed"] = elapsed
        print(f"\n> {question}  ({elapsed:.1f} s)")
        print(f"  compris : {answer.get('resolved')}")
        print(f"  agents  : {', '.join(answer.get('agents_used', []))}")
        print(f"  pièces  : {[item.get('kind') for item in answer.get('attachments', [])]}")
        print(f"  réponse : {answer.get('answer', '')[:200]}")
        for draft in _attachments(answer, "email_draft"):
            print(f"  email   : {str(draft.get('data', {}).get('body', ''))[:200]}")
        return answer

    # Turn 1: a ten-row table.
    question = "Les 10 clients les plus à risque"
    answer = turn(question)
    tables = [
        t
        for t in _attachments(answer, "table")
        if isinstance(t.get("data"), list) and len(t["data"]) == 10
    ]
    if tables:
        third = tables[0]["data"][2]
    results.append((question, bool(tables), "table de 10 lignes", answer["_elapsed"]))

    # Turn 2: "la troisième" resolves to row 3 of turn 1.
    question = "Pourquoi la troisième risque de partir ?"
    answer = turn(question)
    name = _full_name(third)
    agents = answer.get("agents_used", [])
    ok = (
        bool(name)
        and name.lower() in str(answer.get("resolved") or "").lower()
        and ("ExplanationAgent" in agents or "PredictionAgent" in agents)
    )
    results.append(
        (question, ok, f"résout « {name or '?'} » + Explanation/Prediction", answer["_elapsed"])
    )

    # Turn 3: an email draft for her, Advisor consulted before Email.
    question = "Rédige-lui un email"
    answer = turn(question)
    # A formal French email says "Madame Chauveau", so either name proves it is addressed to her.
    names = [
        str(third.get(key, "")).lower() for key in ("first_name", "last_name") if third.get(key)
    ]
    agents = answer.get("agents_used", [])
    drafts = _attachments(answer, "email_draft")
    bodies = [str(d.get("data", {}).get("body", "")).lower() for d in drafts]
    ok = (
        bool(names)
        and any(n in body for n in names for body in bodies)
        and "AdvisorAgent" in agents
        and "EmailAgent" in agents
        and agents.index("AdvisorAgent") < agents.index("EmailAgent")
    )
    results.append(
        (
            question,
            ok,
            f"brouillon adressé à {name or '?'}, Advisor avant Email",
            answer["_elapsed"],
        )
    )

    print("\nRécapitulatif")
    for question, passed, check, elapsed in results:
        print(f"  {'OK   ' if passed else 'ÉCHEC'} {elapsed:5.1f} s  {question}  ({check})")
    return 0 if all(passed for _, passed, _, _ in results) else 1


if __name__ == "__main__":
    sys.exit(main())
