import pytest
from fastapi import HTTPException

import api.planning as planning_api
import api.schedule as schedule_api
from agents.planning.schemas import GlobalPlan, SubtaskSchema, TaskPlanSchema


def _draft_plan():
    return GlobalPlan(
        plan_id="plan-1",
        user_id="user-1",
        status="draft",
        task_plans=[
            TaskPlanSchema(
                task_id="task-1",
                task_title="Prepare presentation",
                task_deadline="2026-12-10",
                subtasks=[
                    SubtaskSchema(
                        subtask_id="subtask-1",
                        task_id="task-1",
                        title="Outline presentation",
                    )
                ],
            )
        ],
    )


@pytest.mark.asyncio
async def test_mixed_schedule_schedules_draft_plan_before_use(monkeypatch):
    draft = _draft_plan()
    scheduled = draft.model_copy(deep=True)
    scheduled.task_plans[0].subtasks[0].scheduled_start = "2026-12-09T09:00:00"
    calls = []

    async def fake_schedule_draft_plan(plan_id, user):
        calls.append((plan_id, user))
        return {"plan": scheduled.model_dump(mode="json")}

    monkeypatch.setattr(planning_api, "schedule_draft_plan", fake_schedule_draft_plan)

    result = await schedule_api._ensure_scheduled_plan("user-1", draft)

    assert calls == [("plan-1", {"uid": "user-1"})]
    assert result.task_plans[0].subtasks[0].scheduled_start == "2026-12-09T09:00:00"


@pytest.mark.asyncio
async def test_mixed_schedule_rejects_plan_when_base_scheduler_assigns_no_slots(monkeypatch):
    draft = _draft_plan()

    async def fake_schedule_draft_plan(plan_id, user):
        return {"plan": draft.model_dump(mode="json")}

    monkeypatch.setattr(planning_api, "schedule_draft_plan", fake_schedule_draft_plan)

    with pytest.raises(HTTPException) as exc_info:
        await schedule_api._ensure_scheduled_plan("user-1", draft)

    assert exc_info.value.status_code == 409
    assert "No subtasks fit into the available schedule slots" in exc_info.value.detail


def test_stale_mixed_schedule_without_assigned_times_is_regenerated():
    plan = _draft_plan()
    plan.mixed_task_plans = [
        TaskPlanSchema(
            task_id="task-1",
            task_title="Prepare presentation",
            subtasks=[
                SubtaskSchema(
                    subtask_id="subtask-1",
                    task_id="task-1",
                    title="Outline presentation",
                )
            ],
        )
    ]

    assert schedule_api._needs_mixed_schedule(plan)

    plan.mixed_task_plans[0].subtasks[0].scheduled_start = "2026-12-09T09:00:00"
    assert not schedule_api._needs_mixed_schedule(plan)
