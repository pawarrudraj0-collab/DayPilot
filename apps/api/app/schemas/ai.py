from typing import Literal

from pydantic import BaseModel, Field


class ParseTaskRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    timezone: str = Field(default="UTC", min_length=1, max_length=64)
    reference_date: str | None = Field(
        default=None, max_length=32, pattern=r"^\d{4}-\d{2}-\d{2}$"
    )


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


class RoutineArchitectRequest(BaseModel):
    transcript: str = Field(min_length=1, max_length=4000)
    timezone: str = Field(default="UTC", min_length=1, max_length=64)
    reference_date: str | None = Field(
        default=None, max_length=32, pattern=r"^\d{4}-\d{2}-\d{2}$"
    )
    wake_time: str | None = Field(
        default="06:00", max_length=5, pattern=r"^([01]\d|2[0-3]):[0-5]\d$"
    )
    sleep_time: str | None = Field(
        default="22:30", max_length=5, pattern=r"^([01]\d|2[0-3]):[0-5]\d$"
    )
    existing_anchors: list[str] = Field(default_factory=list, max_length=30)


class ArchitectTaskItem(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    estimated_minutes: int = Field(ge=5, le=720)
    priority_level: Literal[1, 2, 3, 4] = 2
    category: str | None = Field(default=None, max_length=64)
    is_fixed: bool = False
    fixed_start_time: str | None = None
    fixed_end_time: str | None = None
    loud_reminder: bool = True


class HydrationCheckpoint(BaseModel):
    time: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    amount_ml: int = Field(ge=100, le=1500)
    label: str = Field(min_length=1, max_length=120)


class RoutineVariant(BaseModel):
    id: Literal["option_a", "option_b"]
    name: str = Field(min_length=1, max_length=120)
    summary: str = Field(min_length=1, max_length=240)
    items: list[ArchitectTaskItem] = Field(default_factory=list)


class RoutineArchitectPlan(BaseModel):
    wake_time: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    sleep_time: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    water_goal_liters: float = Field(ge=0.0, le=10.0)
    fixed_blocks: list[ArchitectTaskItem] = Field(default_factory=list)
    flexible_tasks: list[ArchitectTaskItem] = Field(default_factory=list)
    hydration_reminders: list[HydrationCheckpoint] = Field(default_factory=list)
    variants: list[RoutineVariant] = Field(default_factory=list)


class RoutineArchitectResponse(BaseModel):
    status: Literal["ok", "fallback"]
    plan: RoutineArchitectPlan
    reason: str | None = None


class TranscribeAudioRequest(BaseModel):
    audio_base64: str = Field(min_length=1, max_length=8_000_000)
    mime_type: str = Field(default="audio/m4a", min_length=3, max_length=64)


class TranscribeAudioResponse(BaseModel):
    status: Literal["ok", "fallback"]
    transcript: str = ""
    reason: str | None = None
