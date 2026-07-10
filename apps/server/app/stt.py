"""Speech-to-text via Groq Whisper.

Takes a recorded utterance (wav/webm/mp3/m4a/ogg/flac) and returns the text.
Chunked-per-turn: the client records one answer, stops, and posts it here.
"""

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


# Whisper hallucinates these on silence / low-level noise / echo. Drop them so
# the agent (and the group-discussion transcript) don't fill up with phantom
# input. Matched after lowercasing + stripping surrounding punctuation.
_HALLUCINATIONS = {
    # fillers / one-word noise
    "you", "yeah", "yes", "no", "ok", "okay", "oh", "uh", "um", "hmm", "mm",
    "hi", "hey", "hello", "bye", "goodbye", "bye bye", "right", "sure", "so",
    "well", "huh", "what", "yep", "nope", "ah", "eh", "wow", "ha",
    # classic Whisper-on-silence artifacts
    "thank you", "thanks", "thank you very much", "thank you so much",
    "thanks for watching", "thank you for watching", "thanks for listening",
    "please subscribe", "subscribe", "like and subscribe", "don't forget to subscribe",
    "see you", "see you next time", "see you later", "see you soon",
    "i'm sorry", "sorry", "i love you", "i love that", "i miss you",
    "i miss you my friend", "you're welcome", "stay tuned", "good morning",
    "good evening", "good afternoon", "music", "applause", "foreign", "silence",
    "watching", "thanks for your watching", "the end", "to be continued",
}

# Single throwaway words even when wrapped in a short phrase (e.g. "uh,").
_FILLER_WORDS = {"uh", "um", "oh", "hmm", "mm", "ah", "eh", "you", "yeah", "ok", "okay", "hi", "hey", "hello"}


def _is_repetitive(t: str) -> bool:
    """Whisper loops a short phrase over and over on noise/echo/silence
    (e.g. 'I'm going to get you a chair' x3). Detect and drop those."""
    words = t.split()
    n = len(words)
    if n < 6:
        return False
    # A short phrase repeated back-to-back from the start.
    for plen in range(1, 9):
        if plen * 3 > n:
            break
        phrase = words[:plen]
        reps = 1
        i = plen
        while i + plen <= n and words[i : i + plen] == phrase:
            reps += 1
            i += plen
        if reps >= 3:
            return True
    # Very low lexical diversity over a longer clip = looping/garbled.
    if n >= 10 and len(set(words)) / n < 0.5:
        return True
    return False


def _looks_like_noise(text: str) -> bool:
    t = text.strip().lower().strip(" .!?,-…\"'")
    if len(t) < 2:  # empty / single char (often just punctuation)
        return True
    if t in _HALLUCINATIONS:
        return True
    if _is_repetitive(t):
        return True
    # Compare with internal punctuation removed ("i miss you, my friend" etc.).
    compact = " ".join("".join(c for c in t if c.isalpha() or c == " ").split())
    if compact in _HALLUCINATIONS:
        return True
    words = [w for w in t.replace(",", " ").split() if w]
    # A single short word that isn't meaningful content -> noise.
    if len(words) <= 1 and (len(t) <= 4 or t in _FILLER_WORDS):
        return True
    # Bracketed sound tags like [music] / (applause).
    if t.startswith(("[", "(")) and t.endswith(("]", ")")):
        return True
    return False


def transcribe(audio_bytes: bytes, filename: str = "audio.webm") -> dict:
    client = _get_client()
    try:
        result = client.audio.transcriptions.create(
            model=settings.groq_stt_model,
            file=(filename, audio_bytes),
            response_format="json",
            language="en",  # avoids language-guessing hallucinations
            temperature=0.0,  # most literal transcription
        )
    except Exception as e:
        raise RuntimeError(f"Groq STT failed: {e}")

    text = result.text.strip()
    if _looks_like_noise(text):
        return {"text": ""}  # treated as "no answer" by the client
    return {"text": text}
