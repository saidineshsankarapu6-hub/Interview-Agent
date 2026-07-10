"""Save and retrieve a user's past interviews and group discussions."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .billing import consume_credit
from .db import get_db
from .deps import get_current_user
from .models_db import PracticeSession, User
from .schemas import SaveSessionRequest, SessionDetail, SessionSummary

router = APIRouter(prefix="/api/sessions", tags=["history"])


def _overall(report: dict) -> float:
    try:
        return float(report.get("overall_score", 0) or 0)
    except (TypeError, ValueError):
        return 0.0


@router.post("", response_model=SessionDetail, status_code=status.HTTP_201_CREATED)
def save_session(
    req: SaveSessionRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> PracticeSession:
    sess = PracticeSession(
        user_id=user.id,
        kind=req.kind,
        role=req.role,
        topic=req.topic,
        difficulty=req.difficulty,
        jd=req.jd,
        resume=req.resume,
        transcript=[t.model_dump() for t in req.transcript],
        report=req.report,
        overall_score=_overall(req.report),
        elapsed_seconds=req.elapsed_seconds,
    )
    db.add(sess)
    db.commit()
    db.refresh(sess)
    # Spend a credit for this completed session (free allowance first, admins free).
    consume_credit(db, user)
    return sess


@router.get("", response_model=list[SessionSummary])
def list_sessions(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[PracticeSession]:
    rows = db.scalars(
        select(PracticeSession)
        .where(PracticeSession.user_id == user.id)
        .order_by(PracticeSession.created_at.desc())
    ).all()
    return list(rows)


@router.get("/{session_id}", response_model=SessionDetail)
def get_session(
    session_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> PracticeSession:
    sess = db.get(PracticeSession, session_id)
    if sess is None or sess.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    return sess


@router.delete("/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_session(
    session_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    sess = db.get(PracticeSession, session_id)
    if sess is None or sess.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    db.delete(sess)
    db.commit()
