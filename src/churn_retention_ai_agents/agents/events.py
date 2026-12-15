"""Live call/return events, so the frontend can draw the agent graph while a request runs."""

from __future__ import annotations

import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any

Emit = Callable[[dict[str, Any]], None]


def _ts() -> int:
    return int(time.time() * 1000)


@contextmanager
def exchange(emit: Emit | None, caller: str, callee: str, message: str) -> Iterator[dict[str, str]]:
    """Emit a `call` now and a `return` when the block ends; the block sets reply["message"]."""
    reply = {"message": ""}
    if emit is None:
        yield reply
        return
    emit({"type": "call", "from": caller, "to": callee, "message": message, "ts": _ts()})
    start = time.perf_counter()
    try:
        yield reply
    except Exception:
        reply["message"] = reply["message"] or "échec"
        raise
    finally:
        emit(
            {
                "type": "return",
                "from": callee,
                "to": caller,
                "message": reply["message"] or "terminé",
                "duration_ms": round((time.perf_counter() - start) * 1000, 1),
                "ts": _ts(),
            }
        )
