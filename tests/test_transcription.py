"""POST /audio/transcribe: the microphone route, with Groq replaced by a fake."""

from __future__ import annotations

import httpx
import pytest
from fastapi.testclient import TestClient

from churn_retention_ai_agents.api import transcription
from churn_retention_ai_agents.api.app import create_app


def _post(audio: bytes = b"RIFF....", content_type: str = "audio/webm;codecs=opus"):
    return TestClient(create_app()).post("/audio/transcribe", files={"audio": ("question.webm", audio, content_type)})


def test_without_groq_key_the_mic_reports_it_is_off(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GROQ_API_KEY", raising=False)

    response = _post()

    assert response.status_code == 503
    assert "GROQ_API_KEY" in response.json()["detail"]


def test_rejects_files_that_are_not_audio(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "test-key")

    response = _post(content_type="application/pdf")

    assert response.status_code == 415


def test_sends_french_whisper_request_and_returns_the_text(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    sent = {}

    def fake_post(url, **kwargs):
        sent.update(url=url, **kwargs)
        return httpx.Response(200, json={"text": " Quelle offre proposer à Nicole ? "})

    monkeypatch.setattr(transcription.httpx, "post", fake_post)

    response = _post()

    assert response.status_code == 200
    assert response.json() == {"text": "Quelle offre proposer à Nicole ?"}
    assert sent["url"] == transcription.GROQ_TRANSCRIPTION_URL
    assert sent["data"]["language"] == "fr"
    assert sent["files"]["file"][2] == "audio/webm"
    assert sent["headers"]["Authorization"] == "Bearer test-key"


def test_groq_refusal_becomes_a_readable_502(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.setattr(transcription.httpx, "post", lambda url, **kwargs: httpx.Response(403, text="forbidden"))

    response = _post()

    assert response.status_code == 502
    assert "HTTP 403" in response.json()["detail"]
