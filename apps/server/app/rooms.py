"""Multiplayer group-discussion rooms: real people join via a link, an AI
moderator (David) runs the discussion, and everyone is evaluated at the end.

Real-time state lives in memory (one process). Each room has a short share code;
participants connect over a WebSocket and everything is broadcast to the room.
"""

import asyncio
import json
import secrets
from dataclasses import dataclass, field

from fastapi import WebSocket, WebSocketDisconnect

from .config import settings
from .interview import _get_client
from .security import decode_access_token

_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no easily-confused chars


def _gen_code(n: int = 5) -> str:
    return "".join(secrets.choice(_ALPHABET) for _ in range(n))


@dataclass
class Participant:
    name: str
    ws: WebSocket
    is_host: bool = False
    peer_id: str = ""  # stable id for WebRTC signalling


@dataclass
class Room:
    code: str
    host_user_id: int
    topic: str
    host_name: str = ""
    status: str = "lobby"  # lobby | active | ended
    participants: dict[int, Participant] = field(default_factory=dict)  # id(ws) -> Participant
    transcript: list[dict] = field(default_factory=list)  # {speaker, role, text}
    evaluations: list[dict] = field(default_factory=list)
    summary: str = ""
    moderating: bool = False
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def names(self) -> list[str]:
        # Distinct human participant names (the moderator is the AI).
        seen: list[str] = []
        for p in self.participants.values():
            if p.name not in seen:
                seen.append(p.name)
        return seen

    def state(self) -> dict:
        host = next((p.name for p in self.participants.values() if p.is_host), "")
        return {
            "code": self.code,
            "topic": self.topic,
            "status": self.status,
            "participants": self.names(),
            "peers": [{"id": p.peer_id, "name": p.name} for p in self.participants.values()],
            "host": host,
        }

    def by_peer(self, peer_id: str) -> "Participant | None":
        return next((p for p in self.participants.values() if p.peer_id == peer_id), None)


class RoomManager:
    def __init__(self) -> None:
        self.rooms: dict[str, Room] = {}

    def create(self, host_user_id: int, topic: str) -> Room:
        code = _gen_code()
        while code in self.rooms:
            code = _gen_code()
        room = Room(code=code, host_user_id=host_user_id, topic=topic.strip())
        self.rooms[code] = room
        return room

    def get(self, code: str) -> Room | None:
        return self.rooms.get((code or "").upper())

    def remove(self, code: str) -> None:
        self.rooms.pop(code, None)


manager = RoomManager()


async def broadcast(room: Room, message: dict) -> None:
    dead: list[int] = []
    for key, p in list(room.participants.items()):
        try:
            await p.ws.send_json(message)
        except Exception:
            dead.append(key)
    for key in dead:
        room.participants.pop(key, None)


# --- AI moderator -----------------------------------------------------------
def _transcript_text(room: Room) -> str:
    lines = []
    for t in room.transcript:
        who = "MODERATOR" if t.get("role") == "moderator" else t.get("speaker", "Someone")
        lines.append(f"{who}: {t.get('text', '')}")
    return "\n".join(lines)


def moderator_line(room: Room, kind: str) -> str:
    """Generate a spoken moderator line. kind = 'intro' | 'continue'."""
    names = room.names()
    roster = ", ".join(names) if names else "the participants"
    # Hard constraint: the model loves to invent extra GD attendees (Rohan, Aisha…)
    # and call on people who aren't here. Pin it to the real, current roster.
    base = (
        "You are David, the warm, fair, human moderator of a SMALL live group discussion. "
        "Speak naturally in ONE or two short spoken sentences. No lists, markdown, or stage directions.\n"
        f"The ONLY people in this room are: {roster}. "
        "Never invent, assume, greet, or call on anyone whose name is not in that exact list. "
        "If you bring someone in, use one of those exact names — do not make up extra participants."
    )
    if kind == "intro":
        user = (
            "Open the discussion. Warmly welcome the group in one sentence and clearly state the topic: "
            f'"{room.topic}". Then invite anyone to share their opening view. Do NOT call on a specific person.'
        )
    else:
        recent_mod = [t["text"] for t in room.transcript if t.get("role") == "moderator"][-3:]
        avoid = ""
        if recent_mod:
            joined = " / ".join(f'"{m}"' for m in recent_mod)
            avoid = (
                f"\n\nYou have ALREADY said these — say something different, do not repeat them: {joined}"
            )
        user = (
            f'Topic: "{room.topic}".\n\n'
            f"Discussion so far:\n{_transcript_text(room)}\n\n"
            "Give ONE short, fresh moderator line that moves things forward: either build on the most "
            "recent point and ask the group an open question, or invite ONE quiet participant (by their "
            "exact name from the room) to share. Stay on the topic. Do not summarize the whole discussion "
            "and do not keep saying 'let's refocus'." + avoid
        )
    try:
        resp = _get_client().chat.completions.create(
            model=settings.groq_chat_model,
            messages=[{"role": "system", "content": base}, {"role": "user", "content": user}],
            temperature=0.6,
            max_tokens=90,
        )
        return resp.choices[0].message.content.strip()
    except Exception:
        if kind == "intro":
            return f"Welcome everyone! Today's topic is: {room.topic}. Who'd like to start us off?"
        return "Thanks — some great points. Let's hear another perspective on this."


_EVAL_SCHEMA = """{
  "participants": [{"name": "<exact participant name>", "score": <integer 1-10>, "strengths": "<one sentence>", "improvement": "<one sentence>"}],
  "summary": "<2-3 sentence overview of how the discussion went and who stood out>"
}"""


def evaluate_room(room: Room) -> dict:
    names = room.names()
    system = (
        "You are an experienced group-discussion assessor. Evaluate EACH listed participant on "
        "their actual contributions to this group discussion: content & relevance, communication, "
        "assertiveness, and listening. Be fair and specific. Respond with a single valid JSON object only."
    )
    user = (
        f'TOPIC: {room.topic}\n\nPARTICIPANTS: {", ".join(names)}\n\n'
        f"TRANSCRIPT:\n{_transcript_text(room) or '(no contributions)'}\n\n"
        f"Return JSON exactly like:\n{_EVAL_SCHEMA}\n"
        "Include every participant by their exact name. If someone barely spoke, score low and say so."
    )
    try:
        resp = _get_client().chat.completions.create(
            model=settings.groq_report_model,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            temperature=0.3,
            max_tokens=1200,
            response_format={"type": "json_object"},
        )
        data = json.loads(resp.choices[0].message.content)
    except Exception as e:  # noqa: BLE001
        data = {
            "participants": [
                {"name": n, "score": 0, "strengths": "", "improvement": f"Evaluation failed: {e}"}
                for n in names
            ],
            "summary": "The evaluation could not be generated.",
        }
    return data


# --- WebSocket session ------------------------------------------------------
async def _run_moderator(room: Room, kind: str) -> None:
    async with room.lock:
        if room.moderating:
            return
        room.moderating = True
    try:
        await broadcast(room, {"type": "thinking"})
        text = await asyncio.to_thread(moderator_line, room, kind)
        entry = {"speaker": "David", "role": "moderator", "text": text}
        room.transcript.append(entry)
        await broadcast(room, {"type": "message", **entry})
    finally:
        room.moderating = False


def _persist_room(room: Room) -> None:
    """Save the room result to the host's history and spend their credit."""
    try:
        from .billing import consume_credit
        from .db import SessionLocal
        from .models_db import PracticeSession, User

        db = SessionLocal()
        try:
            host = db.get(User, room.host_user_id)
            if host is None:
                return
            host_eval = next((e for e in room.evaluations if e.get("name") == room.host_name), None)
            score = float(host_eval.get("score", 0)) if host_eval else 0.0
            report = {
                "overall_score": score,
                "summary": room.summary,
                "competencies": [],
                "strengths": [host_eval["strengths"]] if host_eval and host_eval.get("strengths") else [],
                "improvements": [host_eval["improvement"]] if host_eval and host_eval.get("improvement") else [],
                "sample_answers": [],
            }
            sess = PracticeSession(
                user_id=host.id,
                kind="group_discussion",
                topic=room.topic,
                difficulty="medium",
                transcript=list(room.transcript),
                report=report,
                overall_score=score,
                elapsed_seconds=0.0,
            )
            db.add(sess)
            db.commit()
            consume_credit(db, host)
        finally:
            db.close()
    except Exception:
        pass


async def _end_room(room: Room) -> None:
    room.status = "ended"
    await broadcast(room, {"type": "state", "room": room.state()})
    await broadcast(room, {"type": "thinking"})
    data = await asyncio.to_thread(evaluate_room, room)
    room.evaluations = data.get("participants", [])
    room.summary = data.get("summary", "")
    await broadcast(
        room,
        {
            "type": "ended",
            "evaluations": room.evaluations,
            "summary": room.summary,
            "transcript": room.transcript,
        },
    )
    _persist_room(room)


async def handle_room_ws(ws: WebSocket, code: str) -> None:
    await ws.accept()
    room = manager.get(code)
    if room is None:
        await ws.send_json({"type": "error", "detail": "Room not found or already closed."})
        await ws.close()
        return

    # First message must be a join with a display name (+ optional auth token).
    try:
        join = await ws.receive_json()
    except Exception:
        await ws.close()
        return
    name = ((join.get("name") or "").strip() or "Guest")[:40]
    token = join.get("token")
    uid = decode_access_token(token) if token else None
    is_host = uid is not None and uid == room.host_user_id
    if is_host and not room.host_name:
        room.host_name = name

    key = id(ws)
    peer_id = secrets.token_hex(4)
    room.participants[key] = Participant(name=name, ws=ws, is_host=is_host, peer_id=peer_id)

    await ws.send_json({"type": "welcome", "you": {"name": name, "is_host": is_host, "id": peer_id}})
    await broadcast(room, {"type": "state", "room": room.state()})
    await broadcast(room, {"type": "system", "text": f"{name} joined"})
    if room.transcript:
        await ws.send_json({"type": "history", "transcript": room.transcript})
    if room.status == "ended":
        await ws.send_json(
            {"type": "ended", "evaluations": room.evaluations, "summary": room.summary,
             "transcript": room.transcript}
        )

    try:
        while True:
            msg = await ws.receive_json()
            kind = msg.get("type")
            p = room.participants.get(key)
            if p is None:
                break
            if kind == "rtc":
                # Relay a WebRTC signalling message to one peer (mesh audio).
                target = room.by_peer(msg.get("to", ""))
                if target is not None:
                    try:
                        await target.ws.send_json(
                            {"type": "rtc", "from": p.peer_id, "data": msg.get("data")}
                        )
                    except Exception:
                        pass
            elif kind == "contribute" and room.status == "active":
                text = (msg.get("text") or "").strip()
                if text:
                    entry = {"speaker": p.name, "role": "participant", "text": text}
                    room.transcript.append(entry)
                    await broadcast(room, {"type": "message", **entry})
                    # The moderator chimes in only periodically, and only once there's
                    # been some real discussion since it last spoke — otherwise short,
                    # noisy utterances make David dominate the room.
                    since_mod = 0
                    for x in reversed(room.transcript):
                        if x["role"] == "moderator":
                            break
                        if x["role"] == "participant" and len(x["text"].split()) >= 3:
                            since_mod += 1
                    if since_mod >= 3:
                        await _run_moderator(room, "continue")
            elif kind == "start" and p.is_host and room.status == "lobby":
                room.status = "active"
                await broadcast(room, {"type": "state", "room": room.state()})
                await _run_moderator(room, "intro")
            elif kind == "moderator" and p.is_host and room.status == "active":
                await _run_moderator(room, "continue")
            elif kind == "end" and p.is_host and room.status != "ended":
                await _end_room(room)
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        room.participants.pop(key, None)
        if room.status != "ended":
            await broadcast(room, {"type": "system", "text": f"{name} left"})
            await broadcast(room, {"type": "state", "room": room.state()})
        elif not room.participants:
            manager.remove(room.code)
