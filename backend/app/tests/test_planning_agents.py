from datetime import datetime, timedelta
import threading
import time
import pytest

from agents.planning.schemas import SubtaskSchema, TaskPlanSchema, FreeSlotItem
from agents.planning.decomposition_agent import decompose_task
from agents.planning.priority_agent import prioritize_tasks
from agents.planning.planner_agent import generate_global_plan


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

    def fake_decompose(task):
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
