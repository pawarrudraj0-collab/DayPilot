from typing import Literal

from pydantic import BaseModel, Field


class ParseTaskRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    timezone: str = Field(default="UTC", min_length=1, max_length=64)
    reference_date: str | None = Field(default=None, max_length=32)


class TaskProposal(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    estimated_minutes: int = Field(ge=5, le=480)
    priority_level: Literal[1, 2, 3, 4] = 2
    deadline_at: str | None = None
    category: str | None = Field(default=None, max_length=64)
    is_fixed: bool = False
    fixed_start_time: str | None = None
    recurrence_frequency: Literal["daily", "weekly"] | None = None


class ParseTaskResponse(BaseModel):
    status: Literal["ok", "fallback"]
    proposal: TaskProposal | None = None
    reason: str | None = None


class ProposeRescheduleRequest(BaseModel):
    instruction: str = Field(min_length=1, max_length=500)
    timezone: str = Field(default="UTC", min_length=1, max_length=64)
    task_titles: list[str] = Field(default_factory=list, max_length=50)


class RescheduleIntent(BaseModel):
    trigger: Literal[
        "task_added",
        "task_updated",
        "block_moved",
        "overrun",
        "manual_replan",
    ] = "manual_replan"
    slip_minutes: int | None = Field(default=None, ge=1, le=240)
    target_task_title: str | None = Field(default=None, max_length=160)
    notes: str | None = Field(default=None, max_length=240)


class ProposeRescheduleResponse(BaseModel):
    status: Literal["ok", "fallback"]
    intent: RescheduleIntent | None = None
    reason: str | None = None
