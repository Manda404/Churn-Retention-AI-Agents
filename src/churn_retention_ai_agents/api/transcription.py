"""Speech-to-text for the advisor's microphone: Whisper on Groq."""

from __future__ import annotations

import os

import httpx

from churn_retention_ai_agents.logging import get_logger

logger = get_logger(__name__)

GROQ_TRANSCRIPTION_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
MAX_AUDIO_BYTES = 10 * 1024 * 1024  # a few minutes of speech; Groq accepts more, the UI never needs it


class TranscriptionError(Exception):
    """A transcription failure the API turns into an HTTP error with a French message."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def transcribe(audio: bytes, filename: str, content_type: str) -> str:
    """Return the French transcript of a short recording."""
    content_type = content_type.split(";")[0].strip().lower()  # "audio/webm;codecs=opus" -> "audio/webm"
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key:
        raise TranscriptionError(503, "Transcription désactivée : GROQ_API_KEY n'est pas renseignée dans .env.")
    if not audio:
        raise TranscriptionError(400, "L'enregistrement est vide.")
    if len(audio) > MAX_AUDIO_BYTES:
        raise TranscriptionError(413, "L'enregistrement est trop long (10 Mo maximum).")
    if not content_type.startswith(("audio/", "video/webm")):
        raise TranscriptionError(415, "Ce fichier n'est pas un enregistrement audio.")

    try:
        response = httpx.post(
            GROQ_TRANSCRIPTION_URL,
            headers={"Authorization": f"Bearer {api_key}"},
            files={"file": (filename or "question.webm", audio, content_type)},
            data={
                "model": os.getenv("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo"),
                "language": "fr",
                "response_format": "json",
            },
            timeout=30.0,
        )
    except httpx.HTTPError as exc:
        logger.warning("Groq transcription unreachable: %s", exc)
        raise TranscriptionError(502, "Le service de transcription ne répond pas.") from exc
    if response.status_code != 200:
        logger.warning("Groq transcription failed: HTTP %s %s", response.status_code, response.text[:200])
        raise TranscriptionError(502, f"Le service de transcription a refusé la demande (HTTP {response.status_code}).")
    return str(response.json().get("text", "")).strip()
