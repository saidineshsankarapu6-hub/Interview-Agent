"""Pydantic request/response models for auth and history."""

from datetime import datetime

from pydantic import BaseModel, EmailStr, Field


# --- Auth -------------------------------------------------------------------
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=200)
    name: str = ""


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: int
    email: EmailStr
    name: str
    created_at: datetime
    credits: int = 0
    is_admin: bool = False

    class Config:
        from_attributes = True


class AuthResponse(BaseModel):
    token: str
    user: UserOut


# --- History ----------------------------------------------------------------
class TranscriptTurn(BaseModel):
    role: str = ""  # "agent" | "you" (interview)
    speaker: str = ""  # participant name (group discussion)
    text: str = ""


class SaveSessionRequest(BaseModel):
    kind: str = "interview"  # "interview" | "group_discussion"
    role: str = ""
    topic: str = ""
    difficulty: str = "medium"
    jd: str = ""
    resume: str = ""
    transcript: list[TranscriptTurn] = []
    report: dict = {}
    elapsed_seconds: float = 0.0


class SessionSummary(BaseModel):
    id: int
    kind: str
    role: str
    topic: str
    difficulty: str
    overall_score: float
    elapsed_seconds: float
    created_at: datetime

    class Config:
        from_attributes = True


class SessionDetail(SessionSummary):
    jd: str
    resume: str
    transcript: list
    report: dict

    class Config:
        from_attributes = True


# --- Billing / subscription -------------------------------------------------
class PlanOut(BaseModel):
    id: str
    credits: int
    amount: int
    label: str
    tag: str = ""


class EntitlementOut(BaseModel):
    is_admin: bool
    credits: int
    free_used: int
    free_limit: int
    free_left: int
    can_start: bool
    plans: list[PlanOut]


class BillingInfo(BaseModel):
    upi_id: str
    payee: str
    plan_id: str
    credits: int
    amount: int
    currency: str = "INR"
    upi_uri: str
    qr_data_url: str


class PaymentRequestCreate(BaseModel):
    plan_id: str
    txn_ref: str = Field(min_length=3, max_length=120)


class PaymentRequestOut(BaseModel):
    id: int
    plan_id: str
    credits: int
    amount: int
    txn_ref: str
    status: str
    created_at: datetime

    class Config:
        from_attributes = True


class AdminPaymentOut(BaseModel):
    id: int
    user_id: int
    user_email: str
    user_name: str
    plan_id: str
    credits: int
    amount: int
    txn_ref: str
    status: str
    created_at: datetime
    user_credits: int


# --- Admin: plan & user management ------------------------------------------
class AdminPlanOut(BaseModel):
    id: int
    code: str
    credits: int
    amount: int
    label: str
    tag: str
    active: bool
    sort: int

    class Config:
        from_attributes = True


class PlanCreate(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    credits: int = Field(ge=0)
    amount: int = Field(ge=0)
    label: str = ""
    tag: str = ""
    active: bool = True
    sort: int = 0


class PlanUpdate(BaseModel):
    credits: int | None = None
    amount: int | None = None
    label: str | None = None
    tag: str | None = None
    active: bool | None = None
    sort: int | None = None


class AdminUserOut(BaseModel):
    id: int
    email: EmailStr
    name: str
    credits: int
    is_admin: bool
    sessions: int
    created_at: datetime


class GrantRequest(BaseModel):
    credits: int = 0  # for mode "add"/"set"
    plan_code: str = ""  # optional: grant this plan's credits instead
    mode: str = "add"  # "add" | "set"
