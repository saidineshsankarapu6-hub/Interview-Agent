"""Upload, store, and retrieve a user's resume."""

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .db import get_db
from .deps import get_current_user
from .models_db import User
from .resume import extract_text

router = APIRouter(prefix="/api/resume", tags=["resume"])

MAX_BYTES = 8 * 1024 * 1024  # 8 MB


class ResumeOut(BaseModel):
    filename: str
    text: str
    chars: int


@router.post("", response_model=ResumeOut)
async def upload_resume(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ResumeOut:
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file.")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 8 MB).")
    try:
        text = extract_text(file.filename or "resume", data)
    except RuntimeError as e:
        raise HTTPException(status_code=422, detail=str(e))

    user.resume_text = text
    user.resume_filename = file.filename or "resume"
    db.add(user)
    db.commit()
    return ResumeOut(filename=user.resume_filename, text=text, chars=len(text))


@router.get("", response_model=ResumeOut)
def get_resume(user: User = Depends(get_current_user)) -> ResumeOut:
    return ResumeOut(
        filename=user.resume_filename,
        text=user.resume_text,
        chars=len(user.resume_text or ""),
    )


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def clear_resume(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    user.resume_text = ""
    user.resume_filename = ""
    db.add(user)
    db.commit()
