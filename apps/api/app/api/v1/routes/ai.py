import base64
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.security import AuthenticatedUser, get_current_user
from app.schemas.ai import (
    ParseTaskRequest,
    ParseTaskResponse,
    ProposeRescheduleRequest,
    ProposeRescheduleResponse,
    RoutineArchitectRequest,
    RoutineArchitectResponse,
    TranscribeAudioRequest,
    TranscribeAudioResponse,
)
from app.services.ai_service import AiService, get_ai_service

router = APIRouter(prefix="/ai", tags=["ai"])


@router.post("/parse-task", response_model=ParseTaskResponse)
def parse_task(
    body: ParseTaskRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    ai_service: Annotated[AiService, Depends(get_ai_service)],
) -> ParseTaskResponse:
    return ai_service.parse_task(user.user_id, body)


@router.post("/propose-reschedule", response_model=ProposeRescheduleResponse)
def propose_reschedule(
    body: ProposeRescheduleRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    ai_service: Annotated[AiService, Depends(get_ai_service)],
) -> ProposeRescheduleResponse:
    return ai_service.propose_reschedule(user.user_id, body)


@router.post("/routine-architect", response_model=RoutineArchitectResponse)
def routine_architect(
    body: RoutineArchitectRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    ai_service: Annotated[AiService, Depends(get_ai_service)],
) -> RoutineArchitectResponse:
    return ai_service.routine_architect(user.user_id, body)


@router.post("/transcribe", response_model=TranscribeAudioResponse)
def transcribe_audio(
    body: TranscribeAudioRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    ai_service: Annotated[AiService, Depends(get_ai_service)],
) -> TranscribeAudioResponse:
    try:
        audio_bytes = base64.b64decode(body.audio_base64, validate=True)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid base64 audio payload.",
        ) from exc
    return ai_service.transcribe_audio(user.user_id, audio_bytes, body.mime_type)
