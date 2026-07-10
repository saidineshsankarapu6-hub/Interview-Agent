"""Text-to-speech via Groq PlayAI TTS.

Returns base64 WAV audio. Lip-sync is done on the client from audio amplitude,
so no viseme timing is needed here (and Groq TTS does not provide it).
"""

import base64

from groq import Groq

from .config import settings

_client: Groq | None = None


def _get_client() -> Groq:
    global _client
    if _client is None:
        if not settings.groq_api_key:
            raise RuntimeError(
                "Groq is not configured. Set GROQ_API_KEY in apps/server/.env"
            )
        _client = Groq(api_key=settings.groq_api_key)
    return _client


def synthesize(text: str, voice: str | None = None) -> dict:
    client = _get_client()
    try:
        response = client.audio.speech.create(
            model=settings.groq_tts_model,
            voice=voice or settings.groq_tts_voice,
            input=text,
            response_format="wav",
        )
        audio_bytes = response.read()
    except Exception as e:  # surface a clean message to the client
        raise RuntimeError(f"Groq TTS failed: {e}")

    return {
        "audioBase64": base64.b64encode(audio_bytes).decode("ascii"),
        "mime": "audio/wav",
    }
