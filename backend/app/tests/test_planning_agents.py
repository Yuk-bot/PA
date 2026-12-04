from datetime import datetime, timedelta
import threading
import time
import pytest

from agents.planning.schemas import SubtaskSchema, TaskPlanSchema, FreeSlotItem
from agents.planning.decomposition_agent import _build_prompt, decompose_task
from agents.planning.priority_agent import prioritize_tasks
from agents.planning.planner_agent import generate_global_plan
from agents.planning.engagement_agent import (
    EngagementPlanningAgent,
    _build_mixed_prompt,
    _fallback_schedule_order,
    _is_valid_schedule_order,
)
from agents.planning.schemas import GlobalPlan
from agent_runtime.schemas.models import ExecutionContext, ExecutionMetadata
from services.user_service import get_planning_context


def test_decomposition_prompt_includes_available_user_context():
    prompt = _build_prompt(
        {"title": "Prepare a presentation", "deadline": "2026-12-10"},
        {"profession": "designer", "preferred_session_duration": 45},
    )

    assert "designer" in prompt
    assert "preferred_session_duration" in prompt
    assert "2026-12-10" in prompt


def test_mixed_schedule_prompt_requests_interleaving_and_user_context():
    prompt = _build_mixed_prompt(
        [{
            "task_id": "t1",
            "deadline": "2026-12-10",
            "subtasks": [{"id": "t1-s1", "title": "First step"}],
        }],
        {"productive_hours": ["09:00-11:00"]},
    )

    assert "schedule_order" in prompt
    assert 'Valid subtask IDs (use these exact IDs, with no placeholders)' in prompt
    assert "subtask_id_1" not in prompt
    assert "Interleave subtasks from different tasks" in prompt
    assert "dependency chain contiguous" in prompt
    assert "productive_hours" in prompt


def test_fallback_schedule_order_interleaves_tasks_and_keeps_dependencies_together():
    task_plans = [
        TaskPlanSchema(
            task_id="t1",
            task_title="Task 1",
            subtasks=[
                SubtaskSchema(subtask_id="a1", task_id="t1", title="A1"),
                SubtaskSchema(subtask_id="a2", task_id="t1", title="A2"),
            ],
        ),
        TaskPlanSchema(
            task_id="t2",
            task_title="Task 2",
            subtasks=[
                SubtaskSchema(subtask_id="b1", task_id="t2", title="B1"),
                SubtaskSchema(subtask_id="b2", task_id="t2", title="B2"),
            ],
        ),
    ]

    order = _fallback_schedule_order(task_plans, [])

    assert order == ["a1", "b1", "a2", "b2"]
    assert _is_valid_schedule_order(order, task_plans, [])
    dependency_groups = [["a1", "a2"]]
    assert _fallback_schedule_order(task_plans, dependency_groups) == [
        "a1", "a2", "b1", "b2"
    ]
    assert not _is_valid_schedule_order(
        ["a1", "b1", "a2", "b2"],
        task_plans,
        dependency_groups,
    )


@pytest.mark.asyncio
async def test_planning_context_uses_only_existing_profile_fields(monkeypatch):
    async def fake_get_user_profile(_uid):
        return {
            "profile": {
                "profession": "designer",
                "working_hours": {"start": "08:00", "end": "16:00"},
                "productive_hours": ["09:00-11:00"],
                "preferred_session_duration": 45,
                "timezone": "IST",
            },
            "preferences": {"daily_summary": True},
        }

    monkeypatch.setattr("services.user_service.get_user_profile", fake_get_user_profile)

    context = await get_planning_context("test-user")

    assert context == {
        "profession": "designer",
        "working_hours": {"start": "08:00", "end": "16:00"},
        "productive_hours": ["09:00-11:00"],
        "preferred_session_duration": 45,
        "timezone": "IST",
    }


@pytest.mark.asyncio
async def test_mixed_schedule_uses_model_interleaving_and_profile_context(monkeypatch):
    import agents.planning.engagement_agent as engagement

    start = datetime(2026, 1, 1, 9, 0)
    task_plans = [
        TaskPlanSchema(
            task_id="t1",
            task_title="Task 1",
            task_deadline="2030-01-01T00:00:00",
            subtasks=[
                SubtaskSchema(
                    subtask_id="a1",
                    task_id="t1",
                    title="A1",
                    estimated_minutes=30,
                    scheduled_start=start.isoformat(),
                    scheduled_end=(start + timedelta(minutes=30)).isoformat(),
                ),
                SubtaskSchema(
                    subtask_id="a2",
                    task_id="t1",
                    title="A2",
                    estimated_minutes=30,
                    scheduled_start=(start + timedelta(minutes=30)).isoformat(),
                    scheduled_end=(start + timedelta(minutes=60)).isoformat(),
                    order=1,
                ),
            ],
        ),
        TaskPlanSchema(
            task_id="t2",
            task_title="Task 2",
            task_deadline="2030-01-01T00:00:00",
            subtasks=[
                SubtaskSchema(
                    subtask_id="b1",
                    task_id="t2",
                    title="B1",
                    estimated_minutes=30,
                    scheduled_start=(start + timedelta(minutes=60)).isoformat(),
                    scheduled_end=(start + timedelta(minutes=90)).isoformat(),
                ),
                SubtaskSchema(
                    subtask_id="b2",
                    task_id="t2",
                    title="B2",
                    estimated_minutes=30,
                    scheduled_start=(start + timedelta(minutes=90)).isoformat(),
                    scheduled_end=(start + timedelta(minutes=120)).isoformat(),
                    order=1,
                ),
            ],
        ),
    ]
    plan = GlobalPlan(plan_id="plan-1", user_id="test-user", task_plans=task_plans)
    captured = {}
    saved = []

    class FakeModels:
        def generate_content(self, **kwargs):
            captured["prompt"] = kwargs["contents"]
            captured["config"] = kwargs["config"]
            return type(
                "Response",
                (),
                {
                    "text": (
                        '{"difficulty_levels":{"a1":"easy","a2":"easy","b1":"easy","b2":"easy"},'
                        '"dependency_groups":[],"schedule_order":["a1","b1","a2","b2"]}'
                    )
                },
            )()

    class FakeClient:
        models = FakeModels()

    monkeypatch.setattr(engagement, "_get_client", lambda: FakeClient())
    monkeypatch.setattr(engagement, "get_plan", lambda _uid, _plan_id: plan)
    monkeypatch.setattr(engagement, "save_plan", lambda saved_plan: saved.append(saved_plan))

    result = await EngagementPlanningAgent().run(
        ExecutionContext(
            user_id="test-user",
            session_id="test-session",
            execution_id="test-execution",
            metadata=ExecutionMetadata(execution_id="test-execution"),
        ),
        {
            "plan_id": "plan-1",
            "user_context": {"profession": "designer"},
        },
    )

    assert result.success
    assert "designer" in captured["prompt"]
    assert captured["config"] == {"response_mime_type": "application/json"}
    scheduled_starts = {
        subtask.subtask_id: datetime.fromisoformat(subtask.scheduled_start)
        for task_plan in saved[0].mixed_task_plans
        for subtask in task_plan.subtasks
    }
    assert sorted(scheduled_starts, key=scheduled_starts.get) == ["a1", "b1", "a2", "b2"]


def test_decomposition_fallback(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setattr("agents.planning.decomposition_agent._client", None)
    task = {
        "id": "t1",
        "title": "Build PA App",
        "description": "Create task decomposer",
        "estimated_hours": 3.0,
        "priority": "high",
    }
    subtasks = decompose_task(task)
    assert len(subtasks) >= 1
    for s in subtasks:
        assert s.task_id == "t1"
        assert 15 <= s.estimated_minutes <= 120


@pytest.mark.asyncio
async def test_registered_planning_agents_use_existing_logic(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setattr("agents.planning.decomposition_agent._client", None)
    from agents.planning.decomposition_agent import TaskDecompositionAgent
    from agents.planning.priority_agent import PriorityPlanningAgent
    from agents.planning.planner_agent import ScheduleGenerationAgent
    from agent_runtime.schemas.models import ExecutionContext, ExecutionMetadata

    task = {
        "id": "runtime-task",
        "title": "Prepare project demo",
        "estimated_hours": 1.0,
        "priority": "high",
    }
    free_slots = [
        FreeSlotItem(
            start=datetime.now() + timedelta(hours=1),
            end=datetime.now() + timedelta(hours=4),
            duration_minutes=180,
            date_str=(datetime.now() + timedelta(hours=1)).date().isoformat(),
            is_productive=True,
        )
    ]
    context = ExecutionContext(
        user_id="test-user",
        session_id="test-session",
        execution_id="test-execution",
        metadata=ExecutionMetadata(execution_id="test-execution"),
    )

    decomposition = await TaskDecompositionAgent().run(context, {"tasks": [task]})
    prioritization = await PriorityPlanningAgent().run(
        context,
        {
            "tasks": [task],
            "subtasks_map": decomposition.output_data["subtasks_map"],
            "free_slots": free_slots,
        },
    )
    scheduling = await ScheduleGenerationAgent().run(
        context,
        {
            "task_plans": prioritization.output_data["task_plans"],
            "free_slots": free_slots,
        },
    )

    assert decomposition.success
    assert prioritization.success
    assert scheduling.success
    assert scheduling.output_data["plan"]["task_plans"][0]["task_id"] == "runtime-task"


@pytest.mark.asyncio
async def test_independent_task_decomposition_runs_in_parallel(monkeypatch):
    import agents.planning.decomposition_agent as decomposition

    lock = threading.Lock()
    active = 0
    max_active = 0

    def fake_decompose(task, user_context=None):
        nonlocal active, max_active
        with lock:
            active += 1
            max_active = max(max_active, active)
        time.sleep(0.05)
        with lock:
            active -= 1
        return [
            SubtaskSchema(
                task_id=task["id"],
                title=f"Work on {task['id']}",
            )
        ]

    monkeypatch.setattr(decomposition, "decompose_task", fake_decompose)
    tasks = [{"id": f"task-{index}"} for index in range(4)]

    results = await decomposition.decompose_all_tasks_parallel(
        tasks,
        max_concurrency=3,
    )

    assert set(results) == {task["id"] for task in tasks}
    assert max_active > 1


def test_priority_agent():
    free_slots = [
        FreeSlotItem(
            start=datetime.now(),
            end=datetime.now() + timedelta(minutes=1000),
            duration_minutes=1000,
            date_str=datetime.now().date().isoformat(),
            is_productive=True,
        )
    ]
    tasks = [
        {"id": "t1", "title": "Task 1", "priority": "high", "deadline": (datetime.now() + timedelta(days=2)).isoformat()},
        {"id": "t2", "title": "Task 2", "priority": "low", "deadline": (datetime.now() + timedelta(days=10)).isoformat()},
    ]
    subtasks_map = {
        "t1": [SubtaskSchema(task_id="t1", title="Sub 1", estimated_minutes=60)],
        "t2": [SubtaskSchema(task_id="t2", title="Sub 2", estimated_minutes=60)],
    }
    plans = prioritize_tasks(tasks, subtasks_map, free_slots)
    assert len(plans) == 2
    assert plans[0].task_id == "t1"
    assert plans[1].task_id == "t2"
    assert plans[0].priority_score > plans[1].priority_score


def test_engagement_planner():
    tp1 = TaskPlanSchema(
        task_id="t1",
        task_title="Task 1",
        task_deadline=(datetime.now() + timedelta(days=2)).isoformat(),
        task_priority="high",
        subtasks=[SubtaskSchema(subtask_id="s1", task_id="t1", title="Sub 1", estimated_minutes=45)],
    )
    free_slots = [
        FreeSlotItem(
            start=datetime.now() + timedelta(hours=1),
            end=datetime.now() + timedelta(hours=3),
            duration_minutes=120,
            date_str=(datetime.now() + timedelta(hours=1)).date().isoformat(),
            is_productive=True,
        )
    ]
    plan = generate_global_plan("test_user", [tp1], free_slots, 60)
    assert plan.user_id == "test_user"
    assert plan.summary.total_tasks == 1
    assert plan.summary.scheduled_subtasks == 1
    assert plan.task_plans[0].subtasks[0].scheduled_start is not None
