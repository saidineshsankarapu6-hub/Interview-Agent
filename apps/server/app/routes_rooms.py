"""Create and look up multiplayer group-discussion rooms."""

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .billing import entitlement
from .db import get_db
from .deps import get_current_user
from .models_db import User
from .rooms import manager

router = APIRouter(prefix="/api/rooms", tags=["rooms"])


class CreateRoomRequest(BaseModel):
    topic: str = ""


class RoomOut(BaseModel):
    code: str
    topic: str
    status: str
    participants: int
    exists: bool = True


@router.post("", response_model=RoomOut, status_code=status.HTTP_201_CREATED)
def create_room(
    req: CreateRoomRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> RoomOut:
    ent = entitlement(db, user)
    if not ent["can_start"]:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="You're out of credits — buy a pack to host a discussion.",
        )
    topic = req.topic.strip() or "Is technology making us more or less connected?"
    room = manager.create(user.id, topic)
    return RoomOut(code=room.code, topic=room.topic, status=room.status, participants=0)


@router.get("/{code}", response_model=RoomOut)
def get_room(code: str) -> RoomOut:
    room = manager.get(code)
    if room is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Room not found")
    return RoomOut(
        code=room.code,
        topic=room.topic,
        status=room.status,
        participants=len(room.names()),
    )
