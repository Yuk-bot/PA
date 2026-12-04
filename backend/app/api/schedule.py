from typing import Sequence
from uuid import uuid4
from fastapi import APIRouter, Depends, HTTPException
from middleware.auth import verify_token
from agents.planning.plan_store import get_latest_plan
from agents.planning.schemas import GlobalPlan, TaskPlanSchema
from agent_runtime.orchestrator.root import get_current_run_id, get_root_orchestrator
from services.user_service import get_planning_context

router = APIRouter(prefix="/api/schedule", tags=["Schedule"])


def _has_scheduled_subtasks(task_plans: Sequence[TaskPlanSchema]) -> bool:
    return any(
        subtask.scheduled_start
        for task_plan in task_plans
        for subtask in task_plan.subtasks
    )


async def _ensure_scheduled_plan(uid: str, plan: GlobalPlan) -> GlobalPlan:
    if _has_scheduled_subtasks(plan.task_plans):
        return plan
    if not any(task_plan.subtasks for task_plan in plan.task_plans):
        return plan

    from api.planning import schedule_draft_plan

    result = await schedule_draft_plan(plan.plan_id, {"uid": uid})
    scheduled_plan = GlobalPlan.model_validate(result["plan"])
    if not _has_scheduled_subtasks(scheduled_plan.task_plans):
        raise HTTPException(
            status_code=409,
            detail=(
                "No subtasks fit into the available schedule slots. "
                "Review the plan's deadlines and available working hours before generating a mixed schedule."
            ),
        )
    return scheduled_plan


def _needs_mixed_schedule(plan: GlobalPlan) -> bool:
    return not plan.mixed_task_plans or not _has_scheduled_subtasks(plan.mixed_task_plans)


@router.get("")
async def get_schedule(user=Depends(verify_token)):
    uid = user["uid"]
    plan = get_latest_plan(uid)
    if not plan:
        raise HTTPException(status_code=404, detail="No plan found")
    if _needs_mixed_schedule(plan) and plan.task_plans:
        plan = await _ensure_scheduled_plan(uid, plan)
        user_context = await get_planning_context(uid)
        res = await get_root_orchestrator().execute_workflow(
            app_name="personal_assistant",
            user_id=uid,
            session_id=plan.plan_id,
            input_data={"plan_id": plan.plan_id, "user_context": user_context},
            workflow="mixed_schedule",
            run_id=get_current_run_id() or str(uuid4()),
        )
        if res.success:
            plan = get_latest_plan(uid)
    return {
        "sequential_schedule": [tp.model_dump() for tp in plan.task_plans] if plan else [],
        "mixed_schedule": [tp.model_dump() for tp in plan.mixed_task_plans] if plan and plan.mixed_task_plans else None
    }

@router.get("/mixed")
async def get_mixed_schedule(user=Depends(verify_token)):
    uid = user["uid"]
    plan = get_latest_plan(uid)
    if not plan:
        raise HTTPException(status_code=404, detail="No plan found")
    if _needs_mixed_schedule(plan) and plan.task_plans:
        plan = await _ensure_scheduled_plan(uid, plan)
        user_context = await get_planning_context(uid)
        res = await get_root_orchestrator().execute_workflow(
            app_name="personal_assistant",
            user_id=uid,
            session_id=plan.plan_id,
            input_data={"plan_id": plan.plan_id, "user_context": user_context},
            workflow="mixed_schedule",
            run_id=get_current_run_id() or str(uuid4()),
        )
        if res.success:
            plan = get_latest_plan(uid)
    return {
        "mixed_schedule": [tp.model_dump() for tp in plan.mixed_task_plans] if plan and plan.mixed_task_plans else None
    }

@router.post("/generate-mixed")
async def generate_mixed_schedule(user=Depends(verify_token)):
    uid = user["uid"]
    plan = get_latest_plan(uid)
    if not plan:
        raise HTTPException(status_code=404, detail="No plan found")
    plan = await _ensure_scheduled_plan(uid, plan)
    user_context = await get_planning_context(uid)
    res = await get_root_orchestrator().execute_workflow(
        app_name="personal_assistant",
        user_id=uid,
        session_id=plan.plan_id,
        input_data={"plan_id": plan.plan_id, "user_context": user_context},
        workflow="mixed_schedule",
        run_id=get_current_run_id() or str(uuid4()),
    )
    if not res.success:
        raise HTTPException(status_code=500, detail=res.error or "Failed to generate mixed schedule")
    updated_plan = get_latest_plan(uid)
    return {
        "plan_id": updated_plan.plan_id if updated_plan else plan.plan_id,
        "mixed_schedule": [tp.model_dump() for tp in updated_plan.mixed_task_plans] if updated_plan and updated_plan.mixed_task_plans else []
    }
