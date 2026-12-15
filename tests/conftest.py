"""Shared pytest fixtures."""

from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _no_claude_key(monkeypatch: pytest.MonkeyPatch) -> None:
    # config.py loads .env at import time, so the key must be blanked, not just removed: no test calls the real Claude.
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")
