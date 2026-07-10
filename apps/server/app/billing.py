"""Credit-based subscription: plans, UPI QR, entitlement, credit consumption."""

import base64
import io
from urllib.parse import quote

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import settings
from .models_db import Plan, PracticeSession, User

# Default credit packs, seeded into the DB on first run. Admins edit them after.
DEFAULT_PLANS = [
    {"code": "p10", "credits": 10, "amount": 149, "label": "10 interviews", "tag": "Starter", "sort": 1},
    {"code": "p50", "credits": 50, "amount": 499, "label": "50 interviews", "tag": "Popular", "sort": 2},
    {"code": "p100", "credits": 100, "amount": 899, "label": "100 interviews", "tag": "Best value", "sort": 3},
]


def seed_plans(db: Session) -> None:
    """Insert the default plans once, if the table is empty."""
    existing = db.scalar(select(func.count()).select_from(Plan)) or 0
    if existing:
        return
    for p in DEFAULT_PLANS:
        db.add(Plan(active=True, **p))
    db.commit()


def public_plan(p: Plan) -> dict:
    """The user-facing shape (id == code, so the client uses the code)."""
    return {"id": p.code, "credits": p.credits, "amount": p.amount, "label": p.label, "tag": p.tag}


def list_plans(db: Session, active_only: bool = True) -> list[Plan]:
    stmt = select(Plan).order_by(Plan.sort, Plan.amount)
    if active_only:
        stmt = stmt.where(Plan.active.is_(True))
    return list(db.scalars(stmt).all())


def get_plan(db: Session, code: str) -> Plan | None:
    return db.scalar(select(Plan).where(Plan.code == code))


def upi_uri(amount: int) -> str:
    """A standard UPI deep link any UPI app can open / scan, for `amount` rupees."""
    tn = quote("Interview Coach credits")
    return (
        f"upi://pay?pa={settings.upi_id}&pn={quote(settings.upi_payee)}"
        f"&am={amount}&cu=INR&tn={tn}"
    )


def qr_data_url(amount: int) -> str:
    """Base64 PNG data URL of the UPI QR for `amount` (empty if qrcode missing)."""
    try:
        import qrcode
    except ImportError:
        return ""
    img = qrcode.make(upi_uri(amount))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def sessions_used(db: Session, user: User) -> int:
    return db.scalar(
        select(func.count()).select_from(PracticeSession).where(PracticeSession.user_id == user.id)
    ) or 0


def entitlement(db: Session, user: User) -> dict:
    used = sessions_used(db, user)
    free_left = max(0, settings.free_session_limit - used)
    can_start = bool(user.is_admin or free_left > 0 or user.credits > 0)
    return {
        "is_admin": user.is_admin,
        "credits": user.credits,
        "free_used": used,
        "free_limit": settings.free_session_limit,
        "free_left": free_left,
        "can_start": can_start,
        "plans": [public_plan(p) for p in list_plans(db, active_only=True)],
    }


def consume_credit(db: Session, user: User) -> None:
    """Called after a session is saved: the free allowance is used up first, then
    a prepaid credit is spent (admins never consume)."""
    if user.is_admin:
        return
    # sessions_used already includes the session just saved, so the free
    # allowance covers the first `free_session_limit` saves.
    if sessions_used(db, user) <= settings.free_session_limit:
        return
    if user.credits > 0:
        user.credits -= 1
        db.add(user)
        db.commit()
