"""User-facing billing: entitlement, plans, UPI info/QR, submit a payment."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .billing import entitlement, get_plan, qr_data_url, upi_uri
from .config import settings
from .db import get_db
from .deps import get_current_user
from .models_db import PaymentRequest, User
from .schemas import BillingInfo, EntitlementOut, PaymentRequestCreate, PaymentRequestOut

router = APIRouter(prefix="/api/billing", tags=["billing"])


@router.get("/entitlement", response_model=EntitlementOut)
def get_entitlement(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    return entitlement(db, user)


@router.get("/info", response_model=BillingInfo)
def billing_info(
    plan_id: str = Query(..., alias="plan"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> BillingInfo:
    plan = get_plan(db, plan_id)
    if plan is None:
        raise HTTPException(status_code=404, detail="Unknown plan")
    return BillingInfo(
        upi_id=settings.upi_id,
        payee=settings.upi_payee,
        plan_id=plan.code,
        credits=plan.credits,
        amount=plan.amount,
        upi_uri=upi_uri(plan.amount),
        qr_data_url=qr_data_url(plan.amount),
    )


@router.post("/request", response_model=PaymentRequestOut, status_code=status.HTTP_201_CREATED)
def submit_payment(
    req: PaymentRequestCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> PaymentRequest:
    plan = get_plan(db, req.plan_id)
    if plan is None:
        raise HTTPException(status_code=404, detail="Unknown plan")
    pending = db.scalar(
        select(PaymentRequest).where(
            PaymentRequest.user_id == user.id, PaymentRequest.status == "pending"
        )
    )
    if pending is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already have a payment awaiting verification.",
        )
    pr = PaymentRequest(
        user_id=user.id,
        plan_id=plan.code,
        credits=plan.credits,
        amount=plan.amount,
        txn_ref=req.txn_ref.strip(),
        status="pending",
    )
    db.add(pr)
    db.commit()
    db.refresh(pr)
    return pr


@router.get("/requests", response_model=list[PaymentRequestOut])
def my_requests(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[PaymentRequest]:
    rows = db.scalars(
        select(PaymentRequest)
        .where(PaymentRequest.user_id == user.id)
        .order_by(PaymentRequest.created_at.desc())
    ).all()
    return list(rows)
