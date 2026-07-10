import asyncio
import base64

from fastapi import FastAPI, File, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from .config import settings
from .db import init_db
from .groupdiscussion import generate_gd_report, next_gd_turn, suggest_topics
from .interview import _get_client, next_turn
from .report import generate_report
from .rooms import handle_room_ws
from .routes_admin import router as admin_router
from .routes_auth import router as auth_router
from .routes_billing import router as billing_router
from .routes_history import router as history_router
from .routes_resume import router as resume_router
from .routes_rooms import router as rooms_router
from .streaming import stream_gd_turn, stream_turn
from .stt import transcribe
from .tts import synthesize

app = FastAPI(title="Interview Agent")

# Allow the deployed UI (any origin) to call the API. Auth uses bearer tokens in
# the Authorization header (not cookies), so a wildcard origin is safe here.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(history_router)
app.include_router(resume_router)
app.include_router(billing_router)
app.include_router(admin_router)
app.include_router(rooms_router)


@app.websocket("/ws/room/{code}")
async def ws_room(ws: WebSocket, code: str) -> None:
    await handle_room_ws(ws, code)


def _seed_admin() -> None:
    """Ensure the configured admin account exists and has admin rights."""
    from sqlalchemy import select

    from .db import SessionLocal
    from .models_db import User
    from .security import hash_password

    db = SessionLocal()
    try:
        email = settings.admin_email.lower().strip()
        admin = db.scalar(select(User).where(User.email == email))
        if admin is None:
            db.add(
                User(
                    email=email,
                    name="Admin",
                    password_hash=hash_password(settings.admin_password),
                    is_admin=True,
                )
            )
            db.commit()
        elif not admin.is_admin:
            admin.is_admin = True
            db.add(admin)
            db.commit()
    finally:
        db.close()


def _seed_plans() -> None:
    from .billing import seed_plans
    from .db import SessionLocal

    db = SessionLocal()
    try:
        seed_plans(db)
    finally:
        db.close()


@app.on_event("startup")
def _startup() -> None:
    init_db()
    _seed_admin()
    _seed_plans()


class TtsRequest(BaseModel):
    text: str


class Turn(BaseModel):
    role: str = ""  # "agent" or "you"
    speaker: str = ""  # participant name (group discussion)
    text: str = ""


class InterviewRequest(BaseModel):
    role: str = ""
    jd: str = ""
    resume: str = ""
    difficulty: str = "medium"
    question_number: int = 0
    elapsed_seconds: float = 0.0
    candidate_name: str = ""
    history: list[Turn] = []


class GdTurnRequest(BaseModel):
    topic: str = ""
    difficulty: str = "medium"
    turn_index: int = 0
    elapsed_seconds: float = 0.0
    candidate_name: str = ""
    history: list[Turn] = []


class GdReportRequest(BaseModel):
    topic: str = ""
    candidate_name: str = ""
    history: list[Turn] = []


class TopicRequest(BaseModel):
    role: str = ""


@app.get("/api/health")
def health() -> dict:
    return {"ok": True}


@app.post("/api/warm")
async def warm() -> dict:
    """Pre-warm the chat + TTS models so the first interview turn isn't a cold start."""
    try:
        await asyncio.to_thread(
            lambda: _get_client().chat.completions.create(
                model=settings.groq_chat_model,
                messages=[{"role": "user", "content": "hi"}],
                max_tokens=1,
            )
        )
    except Exception:
        pass
    try:
        audio = await asyncio.to_thread(lambda: synthesize("Hello."))
        wav = base64.b64decode(audio["audioBase64"])
        await asyncio.to_thread(lambda: transcribe(wav, "warm.wav"))
    except Exception:
        pass
    return {"ok": True}


@app.websocket("/ws/interview")
async def ws_interview(ws: WebSocket) -> None:
    await ws.accept()
    try:
        req = await ws.receive_json()
        await stream_turn(ws, req)
    except WebSocketDisconnect:
        return
    except Exception as e:
        try:
            await ws.send_json({"type": "error", "detail": str(e)})
        except Exception:
            pass
    finally:
        try:
            await ws.close()
        except Exception:
            pass


# Sync def -> FastAPI runs it in a threadpool, so the blocking Azure call
# does not stall the event loop.
@app.post("/api/tts")
def tts(req: TtsRequest) -> dict:
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="text is empty")
    try:
        return synthesize(req.text)
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/interview/next")
def interview_next(req: InterviewRequest) -> dict:
    try:
        return next_turn(
            req.role,
            req.jd,
            req.resume,
            [t.model_dump() for t in req.history],
            req.difficulty,
            req.question_number,
            req.elapsed_seconds,
            req.candidate_name,
        )
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/interview/report")
def interview_report(req: InterviewRequest) -> dict:
    try:
        return generate_report(
            req.role, req.jd, req.resume, [t.model_dump() for t in req.history]
        )
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))


# --- Group discussion -------------------------------------------------------
@app.websocket("/ws/gd")
async def ws_gd(ws: WebSocket) -> None:
    await ws.accept()
    try:
        req = await ws.receive_json()
        await stream_gd_turn(ws, req)
    except WebSocketDisconnect:
        return
    except Exception as e:
        try:
            await ws.send_json({"type": "error", "detail": str(e)})
        except Exception:
            pass
    finally:
        try:
            await ws.close()
        except Exception:
            pass


@app.post("/api/gd/next")
def gd_next(req: GdTurnRequest) -> dict:
    try:
        return next_gd_turn(
            req.topic,
            [t.model_dump() for t in req.history],
            req.turn_index,
            req.difficulty,
            req.elapsed_seconds,
            req.candidate_name,
        )
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/gd/report")
def gd_report(req: GdReportRequest) -> dict:
    try:
        return generate_gd_report(
            req.topic, [t.model_dump() for t in req.history], req.candidate_name
        )
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/gd/topics")
def gd_topics(req: TopicRequest) -> dict:
    try:
        return suggest_topics(req.role)
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/stt")
async def stt(file: UploadFile = File(...)) -> dict:
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="empty audio")
    try:
        return transcribe(data, filename=file.filename or "audio.webm")
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))
