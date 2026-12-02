from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.security import AuthenticatedUser, get_current_user
from app.schemas.ai import (
    ParseTaskRequest,
    ParseTaskResponse,
    ProposeRescheduleRequest,
    ProposeRescheduleResponse,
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
