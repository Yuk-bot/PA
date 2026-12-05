from __future__ import annotations
import asyncio
import json
import os
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple
from uuid import uuid4
import logging

from agent_runtime.base.agent import BaseRuntimeAgent
from agent_runtime.orchestrator.registry import register_agent
from agent_runtime.schemas.models import AgentResponse, ExecutionContext
from agents.planning.free_slot_service import get_free_slots
from agents.planning.schemas import (
    FreeSlotItem,
    GlobalPlan,
    PlanSummary,
    ScheduleInput,
    ScheduleOutput,
    SubtaskSchema,
    TaskPlanSchema,
)

logger = logging.getLogger("agents.planning.planner")

DEFAULT_BREAK_MINUTES = 10
LONG_SESSION_BREAK_MINUTES = 15
MAX_TOOL_LOOP_ITERATIONS = 5


def _tool_loop_enabled() -> bool:
    return os.getenv("AGENT_TOOL_LOOP_ENABLED", "false").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }


def _get_tool_loop_client():
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        return None
    try:
        from google import genai

        return genai.Client(api_key=api_key)
    except Exception:
        logger.exception("Could not initialize Gemini schedule tool loop")
        return None


def _schedule_tool_declarations(types):
    object_type = types.Type.OBJECT
    string_type = types.Type.STRING
    schedule_item = types.Schema(
        type=object_type,
        properties={
            "task_id": types.Schema(type=string_type),
            "subtask_id": types.Schema(type=string_type),
            "start": types.Schema(type=string_type),
            "end": types.Schema(type=string_type),
        },
        required=["task_id", "subtask_id", "start", "end"],
    )
    return [
        types.FunctionDeclaration(
            name="get_free_slots",
            description="Read the free slots already calculated for this schedule.",
            parameters=types.Schema(type=object_type, properties={}),
        ),
        types.FunctionDeclaration(
            name="check_conflicts",
            description="Check proposed schedule intervals against free slots and deadlines.",
            parameters=types.Schema(
                type=object_type,
                properties={
                    "schedule": types.Schema(
                        type=types.Type.ARRAY,
                        items=schedule_item,
                    )
                },
                required=["schedule"],
            ),
        ),
        types.FunctionDeclaration(
            name="propose_schedule",
            description="Submit your proposed sequential schedule for validation.",
            parameters=types.Schema(
                type=object_type,
                properties={
                    "schedule": types.Schema(
                        type=types.Type.ARRAY,
                        items=schedule_item,
                    )
                },
                required=["schedule"],
            ),
        ),
    ]


def _parse_deadline(deadline_str: Optional[str], timezone_str: str = "UTC") -> Optional[datetime]:
    if not deadline_str:
        return None
    try:
        dt = datetime.fromisoformat(deadline_str.replace("Z", "+00:00"))
        mapping = {
            "IST": 5.5,
            "UTC": 0.0,
            "GMT": 0.0,
        }
        offset_hours = mapping.get(timezone_str.upper(), 0.0)
        is_midnight = (dt.hour == 0 and dt.minute == 0 and dt.second == 0)
        dl = (dt + timedelta(hours=offset_hours)).replace(tzinfo=None)
        if is_midnight:
            dl = dl.replace(hour=23, minute=59, second=59)
        return dl
    except Exception:
        return None


def _consume_from_slots(slots: List[List], minutes: int) -> None:
    remaining = minutes
    for slot in slots:
        if remaining <= 0:
            break
        consume = min(remaining, slot[2])
        slot[0] = slot[0] + timedelta(minutes=consume)
        slot[2] -= consume
        remaining -= consume


def _schedule_all(
    task_plans: List[TaskPlanSchema],
    free_slots: List[FreeSlotItem],
    preferred_session_duration: int,
    timezone_str: str = "UTC",
) -> Tuple[List[TaskPlanSchema], PlanSummary]:
    sorted_slots_meta = sorted(
        free_slots,
        key=lambda s: (s.date_str, not s.is_productive, s.start),
    )
    slot_state: List[List] = [[s.start, s.end, s.duration_minutes] for s in sorted_slots_meta]

    work_since_break = 0
    breaks_inserted = 0
    total_scheduled_minutes = 0
    all_warnings: List[str] = []
    updated_plans: List[TaskPlanSchema] = []

    for tp in task_plans:
        deadline_dt = _parse_deadline(tp.task_deadline, timezone_str)
        updated_subtasks: List[SubtaskSchema] = []
        unplaced_count = 0

        for subtask in tp.subtasks:
            if work_since_break >= preferred_session_duration:
                break_len = LONG_SESSION_BREAK_MINUTES if work_since_break >= 90 else DEFAULT_BREAK_MINUTES
                _consume_from_slots(slot_state, break_len)
                breaks_inserted += 1
                work_since_break = 0

            needed = subtask.estimated_minutes
            placed = False

            for slot in slot_state:
                slot_start, slot_end, slot_dur = slot
                if slot_dur < needed:
                    continue
                if deadline_dt and slot_start > deadline_dt:
                    continue

                sched_start = slot_start
                sched_end = slot_start + timedelta(minutes=needed)
                slot[0] = sched_end
                slot[2] = slot_dur - needed

                updated_subtasks.append(subtask.model_copy(update={
                    "scheduled_start": sched_start.isoformat(),
                    "scheduled_end": sched_end.isoformat(),
                }))
                work_since_break += needed
                total_scheduled_minutes += needed
                placed = True
                break

            if not placed:
                updated_subtasks.append(subtask)
                unplaced_count += 1

        last_end: Optional[datetime] = None
        for s in updated_subtasks:
            if s.scheduled_end:
                try:
                    dt = datetime.fromisoformat(s.scheduled_end)
                    if last_end is None or dt > last_end:
                        last_end = dt
                except Exception:
                    pass

        can_complete = tp.can_complete_on_time
        warning = tp.warning

        if unplaced_count > 0:
            can_complete = False
            msg = f"'{tp.task_title}': {unplaced_count} subtask(s) could not be scheduled — insufficient free time."
            warning = warning or msg
            all_warnings.append(msg)

        if deadline_dt and last_end and last_end > deadline_dt:
            can_complete = False
            msg = f"'{tp.task_title}': some subtasks fall after the deadline."
            warning = warning or msg
            if msg not in all_warnings:
                all_warnings.append(msg)

        if warning and warning not in all_warnings:
            all_warnings.append(warning)

        updated_plans.append(tp.model_copy(update={
            "subtasks": updated_subtasks,
            "can_complete_on_time": can_complete,
            "warning": warning,
        }))

    all_subtasks = [s for tp in updated_plans for s in tp.subtasks]
    scheduled_sub = sum(1 for s in all_subtasks if s.scheduled_start)
    dates_used = set()
    for s in all_subtasks:
        if s.scheduled_start:
            try:
                dates_used.add(datetime.fromisoformat(s.scheduled_start).date())
            except Exception:
                pass

    span_days = 0
    if len(dates_used) > 1:
        span_days = (max(dates_used) - min(dates_used)).days + 1
    elif dates_used:
        span_days = 1

    summary = PlanSummary(
        total_tasks=len(updated_plans),
        tasks_scheduled=sum(1 for tp in updated_plans if tp.can_complete_on_time),
        tasks_cannot_complete=sum(1 for tp in updated_plans if not tp.can_complete_on_time),
        total_subtasks=len(all_subtasks),
        scheduled_subtasks=scheduled_sub,
        unscheduled_subtasks=len(all_subtasks) - scheduled_sub,
        total_scheduled_hours=round(total_scheduled_minutes / 60, 1),
        warnings=all_warnings,
        breaks_inserted=breaks_inserted,
        schedule_days_span=span_days,
    )

    return updated_plans, summary


def generate_global_plan(
    uid: str,
    task_plans: List[TaskPlanSchema],
    free_slots: List[FreeSlotItem],
    preferred_session_duration: int,
    timezone_str: str = "UTC",
) -> GlobalPlan:
    scheduled_plans, summary = _schedule_all(task_plans, free_slots, preferred_session_duration, timezone_str)
    return GlobalPlan(
        plan_id=str(uuid4()),
        user_id=uid,
        status="active",
        summary=summary,
        task_plans=scheduled_plans,
    )


def _check_schedule_conflicts(
    proposed_schedule: Any,
    task_plans: List[TaskPlanSchema],
    free_slots: List[FreeSlotItem],
    timezone_str: str,
) -> Dict[str, List[str]]:
    conflicts = []
    task_deadlines = {task_plan.task_id: task_plan.task_deadline for task_plan in task_plans}
    intervals = []

    if not isinstance(proposed_schedule, list):
        return {"conflicts": ["schedule must be a list"]}

    for item in proposed_schedule:
        if not isinstance(item, dict):
            conflicts.append("schedule contains an invalid entry")
            continue
        try:
            start = datetime.fromisoformat(item["start"].replace("Z", "+00:00")).replace(tzinfo=None)
            end = datetime.fromisoformat(item["end"].replace("Z", "+00:00")).replace(tzinfo=None)
        except (KeyError, AttributeError, TypeError, ValueError):
            conflicts.append(f"invalid interval for subtask {item.get('subtask_id', 'unknown')}")
            continue
        if end <= start:
            conflicts.append(f"invalid interval for subtask {item.get('subtask_id', 'unknown')}")
            continue
        if not any(
            slot.start.replace(tzinfo=None) <= start
            and end <= slot.end.replace(tzinfo=None)
            for slot in free_slots
        ):
            conflicts.append(f"subtask {item.get('subtask_id', 'unknown')} is outside free slots")
        for previous_start, previous_end, previous_id in intervals:
            if start < previous_end and previous_start < end:
                conflicts.append(
                    f"subtasks {previous_id} and {item.get('subtask_id', 'unknown')} overlap"
                )
        intervals.append((start, end, item.get("subtask_id", "unknown")))

        task_id = item.get("task_id")
        deadline = _parse_deadline(
            task_deadlines.get(task_id) if isinstance(task_id, str) else None,
            timezone_str,
        )
        if deadline and end > deadline:
            conflicts.append(f"subtask {item.get('subtask_id', 'unknown')} is after its deadline")

    return {"conflicts": conflicts}


def _validate_model_schedule(
    proposed_schedule: Any,
    task_plans: List[TaskPlanSchema],
    free_slots: List[FreeSlotItem],
    timezone_str: str,
) -> Dict[str, List[str]]:
    conflicts = list(
        _check_schedule_conflicts(
            proposed_schedule,
            task_plans,
            free_slots,
            timezone_str,
        )["conflicts"]
    )
    if not isinstance(proposed_schedule, list):
        return {"conflicts": conflicts}

    subtask_positions = {
        (task_plan.task_id, subtask.subtask_id): (task_index, subtask_index)
        for task_index, task_plan in enumerate(task_plans)
        for subtask_index, subtask in enumerate(task_plan.subtasks)
    }
    subtasks_by_key = {
        (task_plan.task_id, subtask.subtask_id): subtask
        for task_plan in task_plans
        for subtask in task_plan.subtasks
    }
    placement_counts = {key: 0 for key in subtask_positions}
    ordered_placements = []

    for item in proposed_schedule:
        if not isinstance(item, dict):
            continue
        task_id = item.get("task_id")
        subtask_id = item.get("subtask_id")
        if not isinstance(task_id, str) or not isinstance(subtask_id, str):
            conflicts.append(f"unknown task or subtask id: {task_id}/{subtask_id}")
            continue
        key = (task_id, subtask_id)
        if key not in subtask_positions:
            conflicts.append(f"unknown task or subtask id: {task_id}/{subtask_id}")
            continue

        placement_counts[key] += 1
        if placement_counts[key] > 1:
            conflicts.append(f"subtask {subtask_id} must be scheduled exactly once")

        try:
            start = datetime.fromisoformat(item["start"].replace("Z", "+00:00")).replace(
                tzinfo=None
            )
            end = datetime.fromisoformat(item["end"].replace("Z", "+00:00")).replace(
                tzinfo=None
            )
        except (KeyError, AttributeError, TypeError, ValueError):
            continue
        expected_minutes = subtasks_by_key[key].estimated_minutes
        actual_minutes = (end - start).total_seconds() / 60
        if actual_minutes != expected_minutes:
            conflicts.append(
                f"subtask {subtask_id} duration must match its estimated "
                f"{expected_minutes} minutes"
            )
        task_index, subtask_index = subtask_positions[key]
        ordered_placements.append((start, task_index, subtask_index, task_id, subtask_id))

    for (task_id, subtask_id), count in placement_counts.items():
        if count == 0:
            conflicts.append(f"subtask {subtask_id} must be scheduled exactly once")

    ordered_placements.sort(key=lambda placement: placement[0])
    previous_task_index = -1
    previous_subtask_index = -1
    for _, task_index, subtask_index, task_id, subtask_id in ordered_placements:
        if task_index < previous_task_index:
            conflicts.append(
                f"schedule violates task order: subtasks from {task_id} cannot precede "
                "earlier tasks"
            )
        elif task_index == previous_task_index and subtask_index <= previous_subtask_index:
            conflicts.append(
                f"schedule violates original subtask order for task {task_id} at {subtask_id}"
            )
        if task_index != previous_task_index:
            previous_task_index = task_index
            previous_subtask_index = subtask_index
        else:
            previous_subtask_index = max(previous_subtask_index, subtask_index)

    return {"conflicts": list(dict.fromkeys(conflicts))}


def _global_plan_from_model_schedule(
    uid: str,
    schedule: List[Dict[str, str]],
    task_plans: List[TaskPlanSchema],
    preferred_session_duration: int,
) -> GlobalPlan:
    placements = {
        (item["task_id"], item["subtask_id"]): item
        for item in schedule
    }
    scheduled_plans = []
    total_scheduled_minutes = 0.0
    breaks_inserted = 0
    work_since_break = 0.0
    all_warnings = []
    dates_used = set()

    for task_plan in task_plans:
        scheduled_subtasks = []
        for subtask in task_plan.subtasks:
            placement = placements[(task_plan.task_id, subtask.subtask_id)]
            start = datetime.fromisoformat(
                placement["start"].replace("Z", "+00:00")
            ).replace(tzinfo=None)
            end = datetime.fromisoformat(
                placement["end"].replace("Z", "+00:00")
            ).replace(tzinfo=None)
            duration_minutes = (end - start).total_seconds() / 60
            if work_since_break >= preferred_session_duration:
                breaks_inserted += 1
                work_since_break = 0
            work_since_break += duration_minutes
            total_scheduled_minutes += duration_minutes
            dates_used.add(start.date())
            scheduled_subtasks.append(
                subtask.model_copy(
                    update={
                        "scheduled_start": start.isoformat(),
                        "scheduled_end": end.isoformat(),
                    }
                )
            )

        if task_plan.warning and task_plan.warning not in all_warnings:
            all_warnings.append(task_plan.warning)
        scheduled_plans.append(
            task_plan.model_copy(update={"subtasks": scheduled_subtasks})
        )

    span_days = 0
    if len(dates_used) > 1:
        span_days = (max(dates_used) - min(dates_used)).days + 1
    elif dates_used:
        span_days = 1

    all_subtasks = [subtask for plan in scheduled_plans for subtask in plan.subtasks]
    summary = PlanSummary(
        total_tasks=len(scheduled_plans),
        tasks_scheduled=sum(1 for plan in scheduled_plans if plan.can_complete_on_time),
        tasks_cannot_complete=sum(1 for plan in scheduled_plans if not plan.can_complete_on_time),
        total_subtasks=len(all_subtasks),
        scheduled_subtasks=len(all_subtasks),
        unscheduled_subtasks=0,
        total_scheduled_hours=round(total_scheduled_minutes / 60, 1),
        warnings=all_warnings,
        breaks_inserted=breaks_inserted,
        schedule_days_span=span_days,
    )
    return GlobalPlan(
        user_id=uid,
        status="active",
        summary=summary,
        task_plans=scheduled_plans,
    )


async def _run_schedule_tool_loop(
    context: ExecutionContext,
    request: ScheduleInput,
) -> Tuple[Optional[GlobalPlan], int]:
    client = _get_tool_loop_client()
    if not client:
        return None, 0

    iterations = 0
    proposal: Optional[GlobalPlan] = None
    try:
        from google.genai import types

        slots = get_free_slots(
            context.user_id,
            existing_slots=request.free_slots,
        )

        def read_free_slots(_args: Dict[str, Any]) -> Dict[str, Any]:
            return {"free_slots": [slot.model_dump(mode="json") for slot in slots]}

        def check_conflicts(args: Dict[str, Any]) -> Dict[str, List[str]]:
            return _validate_model_schedule(
                args.get("schedule"),
                request.task_plans,
                slots,
                request.timezone_str,
            )

        def propose_schedule(args: Dict[str, Any]) -> Dict[str, Any]:
            nonlocal proposal
            schedule = args.get("schedule")
            validation = _validate_model_schedule(
                schedule,
                request.task_plans,
                slots,
                request.timezone_str,
            )
            if validation["conflicts"]:
                proposal = None
                return validation
            proposal = _global_plan_from_model_schedule(
                context.user_id,
                schedule,
                request.task_plans,
                request.preferred_session_duration,
            )
            return {
                "conflicts": [],
                "plan": proposal.model_dump(mode="json"),
            }

        tools = {
            "get_free_slots": read_free_slots,
            "check_conflicts": check_conflicts,
            "propose_schedule": propose_schedule,
        }
        declarations = _schedule_tool_declarations(types)
        prompt = (
            "You are the scheduling agent for a personal planner. Place every subtask into the "
            "user's free time slots.\n\n"
            "HARD RULES (a proposal that breaks any of these is rejected):\n"
            "1. Place every subtask exactly once. Use each subtask's estimated_minutes as the exact block length.\n"
            "2. Each block must lie inside one free slot, and blocks must not overlap. You may leave free slots unused.\n"
            "3. Keep the input task order and each task's subtask order. Never interleave subtasks from different tasks.\n"
            "4. Every block must end before its task's deadline.\n\n"
            "GOAL (inside those rules, make the schedule better than simply filling the earliest slots):\n"
            "- Slots with is_productive=true are the user's best hours. Put demanding subtasks (writing, "
            "studying, design, problem solving, planning; judge from the title and description) there. "
            "Put light subtasks (admin, email, quick reviews, tidying) in other slots when the rules allow.\n"
            "- Leave slack before each deadline. Do not finish a task at the last minute when earlier slots are free.\n"
            "- Avoid very long days. Spread work across days when deadlines allow.\n"
            f"- After about {request.preferred_session_duration} minutes of continuous work, leave a gap of at least "
            f"{DEFAULT_BREAK_MINUTES} minutes ({LONG_SESSION_BREAK_MINUTES} minutes after 90 minutes or more of work).\n\n"
            "PROCESS: call get_free_slots if you need the slots again. Build a schedule, call check_conflicts, "
            "fix any conflicts it reports, then call propose_schedule with the final schedule.\n\n"
            f"Task plans: {json.dumps([plan.model_dump(mode='json') for plan in request.task_plans])}\n"
            f"Free slots: {json.dumps([slot.model_dump(mode='json') for slot in slots])}\n"
            f"Preferred session duration: {request.preferred_session_duration}\n"
            f"Timezone: {request.timezone_str}"
        )
        contents = [types.Content(role="user", parts=[types.Part(text=prompt)])]
        config = types.GenerateContentConfig(
            temperature=0,
            tools=[types.Tool(function_declarations=declarations)],
            tool_config=types.ToolConfig(
                function_calling_config=types.FunctionCallingConfig(
                    mode="AUTO",
                    allowed_function_names=list(tools),
                )
            ),
        )

        for iterations in range(1, MAX_TOOL_LOOP_ITERATIONS + 1):
            response = await asyncio.to_thread(
                client.models.generate_content,
                model=os.getenv("AGENT_TOOL_LOOP_MODEL", "gemini-2.5-flash"),
                contents=contents,
                config=config,
            )
            candidates = response.candidates or []
            if not candidates or not candidates[0].content:
                raise ValueError("Gemini returned no tool-loop response.")

            model_content = candidates[0].content
            function_calls = [
                part.function_call
                for part in model_content.parts or []
                if part.function_call
            ]
            if not function_calls:
                raise ValueError("Gemini ended the tool loop before proposing a schedule.")

            contents.append(model_content)
            for function_call in function_calls:
                tool = tools.get(function_call.name)
                if not tool:
                    raise ValueError(f"Gemini requested unapproved tool '{function_call.name}'.")
                args = function_call.args or {}
                if not isinstance(args, dict):
                    args = dict(args)
                tool_result = tool(args)
                contents.append(
                    types.Content(
                        role="user",
                        parts=[
                            types.Part.from_function_response(
                                name=function_call.name,
                                response={"result": tool_result},
                            )
                        ],
                    )
                )

            if proposal is not None:
                return proposal, iterations

            if iterations == MAX_TOOL_LOOP_ITERATIONS:
                return None, iterations
    except Exception:
        logger.exception("Schedule tool loop failed; using the existing sequential scheduler.")
        return None, iterations

    return None, iterations


@register_agent("ScheduleGenerationAgent")
class ScheduleGenerationAgent(BaseRuntimeAgent):
    def __init__(self) -> None:
        super().__init__(
            name="ScheduleGenerationAgent",
            description="Schedules prioritized subtasks into available free-time slots.",
            input_schema=ScheduleInput,
            output_schema=ScheduleOutput,
            state_permissions={"*": "r", "plan": "rw"},
            memory_permissions={"working": "*", "session": "*"},
            retry_policy={"max_retries": 1, "backoff": 1.5},
        )

    async def run(
        self,
        context: ExecutionContext,
        input_data: Dict,
    ) -> AgentResponse:
        request = ScheduleInput.model_validate(input_data)
        loop_enabled = _tool_loop_enabled()
        loop_iterations = 0
        plan = None
        schedule_source = "deterministic_fallback"
        if loop_enabled:
            plan, loop_iterations = await _run_schedule_tool_loop(context, request)
            if plan is not None:
                schedule_source = "model"
        if plan is None:
            plan = generate_global_plan(
                context.user_id,
                request.task_plans,
                request.free_slots,
                request.preferred_session_duration,
                request.timezone_str,
            )
        metadata = {"mock_confidence": 0.95}
        if loop_enabled:
            metadata["tool_loop_iterations"] = loop_iterations
            metadata["schedule_source"] = schedule_source
        output_data = {"plan": plan.model_dump(mode="json")}
        if any(not task_plan.can_complete_on_time for task_plan in plan.task_plans):
            output_data["replan_suggestion"] = {
                "reason": "One or more tasks cannot meet their deadlines in the sequential schedule.",
                "suggested_mode": "mixed",
            }
        return AgentResponse(
            success=True,
            output_data=output_data,
            metadata=metadata,
        )
