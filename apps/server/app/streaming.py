"""WebSocket streaming for an interview turn.

Streams Llama tokens; the moment a full sentence is generated it is synthesized
and pushed to the client, so audio for sentence 1 plays while sentence 2 is
still being generated. Gives low time-to-first-audio and a live-caption effect.
"""

import asyncio
import re

from fastapi import WebSocket

from .config import settings
from .groupdiscussion import (
    ALL_BY_ID,
    build_gd_messages,
    direct_next,
    is_closing,
)
from .interview import _get_client, build_messages, is_end_of_interview
from .tts import synthesize

MAX_CHUNK = 90  # split long sentences into clauses this size for faster TTS


def split_long(sentence: str) -> list[str]:
    sentence = sentence.strip()
    if len(sentence) <= MAX_CHUNK:
        return [sentence] if sentence else []
    pieces: list[str] = []
    buf = ""
    for part in re.split(r"(?<=[,;:])\s+", sentence):
        if not buf:
            buf = part
        elif len(buf) + 1 + len(part) <= MAX_CHUNK:
            buf = f"{buf} {part}"
        else:
            pieces.append(buf)
            buf = part
    if buf:
        pieces.append(buf)
    return pieces


async def stream_turn(ws: WebSocket, req: dict) -> None:
    messages, closing = build_messages(
        req.get("role", ""),
        req.get("jd", ""),
        req.get("resume", ""),
        req.get("history", []),
        req.get("difficulty", "medium"),
        req.get("question_number", 0),
        req.get("elapsed_seconds", 0.0),
        req.get("candidate_name", ""),
    )

    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()

    # Producer (thread): stream tokens, emit a sentence as soon as it completes.
    def produce() -> None:
        buf = ""
        try:
            stream = _get_client().chat.completions.create(
                model=settings.groq_chat_model,
                messages=messages,
                temperature=0.6,
                max_tokens=200,
                stream=True,
            )
            for event in stream:
                delta = event.choices[0].delta.content or ""
                if not delta:
                    continue
                buf += delta
                while True:
                    # Flush on a sentence end, OR on a clause boundary once the
                    # buffer is long enough — so the first audio comes back fast
                    # even when the model writes one long opening sentence.
                    m = re.search(r"[.!?]\s", buf)
                    if not m:
                        clause = re.search(r"[,;:]\s", buf)
                        if clause and clause.end() >= 45:
                            m = clause
                        else:
                            break
                    piece = buf[: m.end()].strip()
                    buf = buf[m.end():]
                    if piece:
                        loop.call_soon_threadsafe(queue.put_nowait, ("chunk", piece))
            if buf.strip():
                loop.call_soon_threadsafe(queue.put_nowait, ("chunk", buf.strip()))
            loop.call_soon_threadsafe(queue.put_nowait, ("end", None))
        except Exception as e:  # noqa: BLE001
            loop.call_soon_threadsafe(queue.put_nowait, ("error", str(e)))

    task = asyncio.create_task(asyncio.to_thread(produce))
    full_text: list[str] = []
    try:
        while True:
            kind, payload = await queue.get()
            if kind == "chunk":
                full_text.append(payload)
                for piece in split_long(payload):
                    audio = await asyncio.to_thread(
                        lambda c=piece: synthesize(c)["audioBase64"]
                    )
                    await ws.send_json({"type": "chunk", "text": piece, "audio": audio})
            elif kind == "end":
                break
            elif kind == "error":
                raise RuntimeError(payload)
    finally:
        await task

    # End the interview if the time budget is up OR the interviewer wrapped up on
    # its own — but only after a few questions, so the opening greeting (which
    # thanks the candidate) can't end it immediately.
    done = is_end_of_interview(
        " ".join(full_text), req.get("question_number", 0), closing
    )
    await ws.send_json({"type": "end", "done": done})


async def stream_gd_turn(ws: WebSocket, req: dict) -> None:
    """Stream ONE group-discussion participant's spoken line (text + audio).

    A lightweight director picks who speaks next from the transcript so the
    discussion flows naturally (peers jump in and react to each other). When the
    moderator pulls the candidate in, `invite_candidate` tells the client to open
    the mic. The candidate can also barge in at any time from the client.
    """
    turn_index = int(req.get("turn_index", 0))
    difficulty = req.get("difficulty", "medium")
    elapsed = float(req.get("elapsed_seconds", 0.0))
    topic = req.get("topic", "")
    history = req.get("history", [])
    candidate_name = req.get("candidate_name", "")

    closing = is_closing(turn_index, elapsed, difficulty)
    if closing:
        speaker_id, invite = "moderator", False
    else:
        speaker_id, invite = direct_next(history)
    speaker = ALL_BY_ID[speaker_id]
    voice = speaker["voice"]

    # Tell the client who is about to speak (and whether the candidate is invited).
    await ws.send_json(
        {
            "type": "meta",
            "speaker_id": speaker_id,
            "name": speaker["name"],
            "voice": voice,
            "invite_candidate": invite,
        }
    )

    messages = build_gd_messages(
        speaker_id, topic, history, candidate_name, closing=closing, invite=invite
    )

    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()

    def produce() -> None:
        buf = ""
        try:
            stream = _get_client().chat.completions.create(
                model=settings.groq_chat_model,
                messages=messages,
                temperature=0.85,
                max_tokens=160,
                stream=True,
            )
            for event in stream:
                delta = event.choices[0].delta.content or ""
                if not delta:
                    continue
                buf += delta
                while True:
                    m = re.search(r"[.!?]\s", buf)
                    if not m:
                        clause = re.search(r"[,;:]\s", buf)
                        if clause and clause.end() >= 45:
                            m = clause
                        else:
                            break
                    piece = buf[: m.end()].strip()
                    buf = buf[m.end():]
                    if piece:
                        loop.call_soon_threadsafe(queue.put_nowait, ("chunk", piece))
            if buf.strip():
                loop.call_soon_threadsafe(queue.put_nowait, ("chunk", buf.strip()))
            loop.call_soon_threadsafe(queue.put_nowait, ("end", None))
        except Exception as e:  # noqa: BLE001
            loop.call_soon_threadsafe(queue.put_nowait, ("error", str(e)))

    task = asyncio.create_task(asyncio.to_thread(produce))
    try:
        while True:
            kind, payload = await queue.get()
            if kind == "chunk":
                for piece in split_long(payload):
                    audio = await asyncio.to_thread(
                        lambda c=piece: synthesize(c, voice=voice)["audioBase64"]
                    )
                    await ws.send_json({"type": "chunk", "text": piece, "audio": audio})
            elif kind == "end":
                break
            elif kind == "error":
                raise RuntimeError(payload)
    finally:
        await task

    await ws.send_json(
        {
            "type": "end",
            "done": closing,
            "speaker_id": speaker_id,
            "invite_candidate": invite,
        }
    )
