"""Admin-only: review UPI payments and grant credits manually."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .billing import get_plan, list_plans
from .db import get_db
from .deps import get_admin_user
from .models_db import PaymentRequest, Plan, PracticeSession, User
from .schemas import (
    AdminPaymentOut,
    AdminPlanOut,
    AdminUserOut,
    GrantRequest,
    PlanCreate,
    PlanUpdate,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _to_out(pr: PaymentRequest) -> AdminPaymentOut:
    return AdminPaymentOut(
        id=pr.id,
        user_id=pr.user_id,
        user_email=pr.user.email if pr.user else "",
        user_name=pr.user.name if pr.user else "",
        plan_id=pr.plan_id,
        credits=pr.credits,
        amount=pr.amount,
        txn_ref=pr.txn_ref,
        status=pr.status,
        created_at=pr.created_at,
        user_credits=pr.user.credits if pr.user else 0,
    )


@router.get("/payments", response_model=list[AdminPaymentOut])
def list_payments(
    status_filter: str = Query("pending", alias="status"),
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
) -> list[AdminPaymentOut]:
    stmt = select(PaymentRequest).order_by(PaymentRequest.created_at.desc())
    if status_filter and status_filter != "all":
        stmt = stmt.where(PaymentRequest.status == status_filter)
    return [_to_out(pr) for pr in db.scalars(stmt).all()]


@router.post("/payments/{payment_id}/approve", response_model=AdminPaymentOut)
def approve_payment(
    payment_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
) -> AdminPaymentOut:
    pr = db.get(PaymentRequest, payment_id)
    if pr is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")
    if pr.status != "approved":  # idempotent: don't double-credit
        pr.user.credits += pr.credits
        pr.status = "approved"
        pr.reviewed_at = datetime.now(timezone.utc)
        pr.reviewed_by = admin.id
        db.add_all([pr.user, pr])
        db.commit()
        db.refresh(pr)
    return _to_out(pr)


@router.post("/payments/{payment_id}/reject", response_model=AdminPaymentOut)
def reject_payment(
    payment_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
) -> AdminPaymentOut:
    pr = db.get(PaymentRequest, payment_id)
    if pr is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")
    pr.status = "rejected"
    pr.reviewed_at = datetime.now(timezone.utc)
    pr.reviewed_by = admin.id
    db.add(pr)
    db.commit()
    db.refresh(pr)
    return _to_out(pr)


# --- Plan management --------------------------------------------------------
@router.get("/plans", response_model=list[AdminPlanOut])
def admin_list_plans(
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
) -> list[Plan]:
    return list_plans(db, active_only=False)


@router.post("/plans", response_model=AdminPlanOut, status_code=status.HTTP_201_CREATED)
def admin_create_plan(
    req: PlanCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
) -> Plan:
    if get_plan(db, req.code) is not None:
        raise HTTPException(status_code=409, detail="A plan with this code already exists.")
    plan = Plan(**req.model_dump())
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return plan


@router.put("/plans/{plan_id}", response_model=AdminPlanOut)
def admin_update_plan(
    plan_id: int,
    req: PlanUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
) -> Plan:
    plan = db.get(Plan, plan_id)
    if plan is None:
        raise HTTPException(status_code=404, detail="Plan not found")
    for field, value in req.model_dump(exclude_unset=True).items():
        setattr(plan, field, value)
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return plan


@router.delete("/plans/{plan_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_plan(
    plan_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
) -> None:
    plan = db.get(Plan, plan_id)
    if plan is None:
        raise HTTPException(status_code=404, detail="Plan not found")
    db.delete(plan)
    db.commit()


# --- User management --------------------------------------------------------
def _user_out(db: Session, u: User) -> AdminUserOut:
    n = db.scalar(
        select(func.count()).select_from(PracticeSession).where(PracticeSession.user_id == u.id)
    ) or 0
    return AdminUserOut(
        id=u.id, email=u.email, name=u.name, credits=u.credits,
        is_admin=u.is_admin, sessions=n, created_at=u.created_at,
    )


@router.get("/users", response_model=list[AdminUserOut])
def admin_list_users(
    q: str = Query("", description="filter by email/name"),
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
) -> list[AdminUserOut]:
    stmt = select(User).order_by(User.created_at.desc())
    if q.strip():
        like = f"%{q.strip().lower()}%"
        stmt = stmt.where(func.lower(User.email).like(like) | func.lower(User.name).like(like))
    return [_user_out(db, u) for u in db.scalars(stmt.limit(200)).all()]


@router.post("/users/{user_id}/grant", response_model=AdminUserOut)
def admin_grant_credits(
    user_id: int,
    req: GrantRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(get_admin_user),
) -> AdminUserOut:
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(status_code=404, detail="User not found")
    amount = req.credits
    if req.plan_code.strip():
        plan = get_plan(db, req.plan_code.strip())
        if plan is None:
            raise HTTPException(status_code=404, detail="Unknown plan")
        amount = plan.credits
    if req.mode == "set":
        u.credits = max(0, amount)
    else:  # add (can be negative to deduct)
        u.credits = max(0, u.credits + amount)
    db.add(u)
    db.commit()
    db.refresh(u)
    return _user_out(db, u)
