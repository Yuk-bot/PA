from datetime import datetime, timedelta
import threading
import time
import pytest

from agents.planning.schemas import SubtaskSchema, TaskPlanSchema, FreeSlotItem
from agents.planning.decomposition_agent import _build_prompt, decompose_task
from agents.planning.priority_agent import prioritize_tasks
from agents.planning.planner_agent import generate_global_plan
from agents.planning.planner_agent import ScheduleGenerationAgent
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


@pytest.mark.asyncio
async def test_sequential_schedule_regression_fixed_input(monkeypatch):
    monkeypatch.delenv("AGENT_TOOL_LOOP_ENABLED", raising=False)
    start = datetime(2026, 1, 1, 9, 0)
    task_plans = [
        TaskPlanSchema(
            task_id="task-1",
            task_title="Task 1",
            task_deadline="2026-01-02T23:59:00",
            subtasks=[
                SubtaskSchema(subtask_id="a1", task_id="task-1", title="A1", estimated_minutes=30),
                SubtaskSchema(subtask_id="a2", task_id="task-1", title="A2", estimated_minutes=30, order=1),
            ],
        ),
        TaskPlanSchema(
            task_id="task-2",
            task_title="Task 2",
            task_deadline="2026-01-02T23:59:00",
            subtasks=[
                SubtaskSchema(subtask_id="b1", task_id="task-2", title="B1", estimated_minutes=30),
                SubtaskSchema(subtask_id="b2", task_id="task-2", title="B2", estimated_minutes=30, order=1),
            ],
        ),
    ]
    free_slots = [
        FreeSlotItem(
            start=start,
            end=start + timedelta(hours=4),
            duration_minutes=240,
            date_str="2026-01-01",
            is_productive=True,
        )
    ]

    expected = generate_global_plan("fixed-user", task_plans, free_slots, 60)
    response = await ScheduleGenerationAgent().run(
        ExecutionContext(
            user_id="fixed-user",
            session_id="fixed-session",
            execution_id="fixed-execution",
            metadata=ExecutionMetadata(execution_id="fixed-execution"),
        ),
        {
            "task_plans": task_plans,
            "free_slots": free_slots,
            "preferred_session_duration": 60,
        },
    )
    plan = GlobalPlan.model_validate(response.output_data["plan"])

    assert response.success
    assert plan.task_plans == expected.task_plans
    scheduled = [
        (subtask.subtask_id, subtask.scheduled_start, subtask.scheduled_end)
        for task_plan in plan.task_plans
        for subtask in task_plan.subtasks
    ]
    assert scheduled == [
        ("a1", "2026-01-01T09:00:00", "2026-01-01T09:30:00"),
        ("a2", "2026-01-01T09:30:00", "2026-01-01T10:00:00"),
        ("b1", "2026-01-01T10:10:00", "2026-01-01T10:40:00"),
        ("b2", "2026-01-01T10:40:00", "2026-01-01T11:10:00"),
    ]
    assert plan.summary.scheduled_subtasks == 4
    assert plan.summary.breaks_inserted == 1
    assert plan.summary.tasks_scheduled == 2
    assert "replan_suggestion" not in response.output_data


@pytest.mark.asyncio
async def test_mixed_schedule_regression_fixed_input(monkeypatch):
    import agents.planning.engagement_agent as engagement

    start = datetime(2026, 1, 1, 9, 0)
    task_plans = [
        TaskPlanSchema(
            task_id="task-1",
            task_title="Task 1",
            task_deadline="2030-01-01T00:00:00",
            priority_score=1,
            subtasks=[
                SubtaskSchema(
                    subtask_id="a1",
                    task_id="task-1",
                    title="A1",
                    estimated_minutes=30,
                    scheduled_start=start.isoformat(),
                    scheduled_end=(start + timedelta(minutes=30)).isoformat(),
                ),
                SubtaskSchema(
                    subtask_id="a2",
                    task_id="task-1",
                    title="A2",
                    estimated_minutes=30,
                    scheduled_start=(start + timedelta(minutes=30)).isoformat(),
                    scheduled_end=(start + timedelta(minutes=60)).isoformat(),
                    order=1,
                ),
            ],
        ),
        TaskPlanSchema(
            task_id="task-2",
            task_title="Task 2",
            task_deadline="2030-01-01T00:00:00",
            priority_score=1,
            subtasks=[
                SubtaskSchema(
                    subtask_id="b1",
                    task_id="task-2",
                    title="B1",
                    estimated_minutes=30,
                    scheduled_start=(start + timedelta(minutes=60)).isoformat(),
                    scheduled_end=(start + timedelta(minutes=90)).isoformat(),
                ),
                SubtaskSchema(
                    subtask_id="b2",
                    task_id="task-2",
                    title="B2",
                    estimated_minutes=30,
                    scheduled_start=(start + timedelta(minutes=90)).isoformat(),
                    scheduled_end=(start + timedelta(minutes=120)).isoformat(),
                    order=1,
                ),
            ],
        ),
    ]
    plan = GlobalPlan(plan_id="fixed-plan", user_id="fixed-user", task_plans=task_plans)

    class FakeModels:
        def generate_content(self, **kwargs):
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

    saved = []
    monkeypatch.setattr(engagement, "_get_client", lambda: FakeClient())
    monkeypatch.setattr(engagement, "get_plan", lambda _uid, _plan_id: plan)
    monkeypatch.setattr(engagement, "save_plan", saved.append)

    result = await EngagementPlanningAgent().run(
        ExecutionContext(
            user_id="fixed-user",
            session_id="fixed-session",
            execution_id="fixed-execution",
            metadata=ExecutionMetadata(execution_id="fixed-execution"),
        ),
        {"plan_id": "fixed-plan"},
    )

    assert result.success
    mixed = result.output_data["mixed_schedule"]
    scheduled = {
        subtask["subtask_id"]: subtask["scheduled_start"]
        for task_plan in mixed
        for subtask in task_plan["subtasks"]
    }
    assert sorted(scheduled, key=scheduled.get) == ["a1", "b1", "a2", "b2"]
    assert scheduled == {
        "a1": "2026-01-01T09:00:00",
        "b1": "2026-01-01T09:30:00",
        "a2": "2026-01-01T10:00:00",
        "b2": "2026-01-01T10:30:00",
    }
    assert len(saved) == 1


def _schedule_tool_loop_inputs():
    task_plans = [
        TaskPlanSchema(
            task_id="task-1",
            task_title="Task 1",
            subtasks=[
                SubtaskSchema(subtask_id="a1", task_id="task-1", title="A1", estimated_minutes=30),
                SubtaskSchema(subtask_id="a2", task_id="task-1", title="A2", estimated_minutes=30, order=1),
            ],
        ),
        TaskPlanSchema(
            task_id="task-2",
            task_title="Task 2",
            subtasks=[
                SubtaskSchema(subtask_id="b1", task_id="task-2", title="B1", estimated_minutes=30),
                SubtaskSchema(subtask_id="b2", task_id="task-2", title="B2", estimated_minutes=30, order=1),
            ],
        ),
    ]
    free_slots = [
        FreeSlotItem(
            start=datetime(2026, 1, 1, 9),
            end=datetime(2026, 1, 1, 12),
            duration_minutes=180,
            date_str="2026-01-01",
        )
    ]
    return task_plans, free_slots


def _schedule_tool_response(name, args):
    from types import SimpleNamespace

    return SimpleNamespace(
        candidates=[
            SimpleNamespace(
                content=SimpleNamespace(
                    parts=[
                        SimpleNamespace(
                            function_call=SimpleNamespace(name=name, args=args),
                            text=None,
                        )
                    ]
                )
            )
        ]
    )


def _schedule_text_response():
    from types import SimpleNamespace

    return SimpleNamespace(
        candidates=[
            SimpleNamespace(
                content=SimpleNamespace(
                    parts=[SimpleNamespace(function_call=None, text="finished")]
                )
            )
        ]
    )


def _schedule_tool_run_args(task_plans, free_slots):
    return (
        ExecutionContext(
            user_id="fixed-user",
            session_id="fixed-session",
            execution_id="fixed-execution",
            metadata=ExecutionMetadata(execution_id="fixed-execution"),
        ),
        {"task_plans": task_plans, "free_slots": free_slots},
    )


@pytest.mark.asyncio
async def test_schedule_tool_loop_uses_valid_model_placements(monkeypatch):
    from types import SimpleNamespace

    import agents.planning.planner_agent as planner

    monkeypatch.setenv("AGENT_TOOL_LOOP_ENABLED", "true")
    task_plans, free_slots = _schedule_tool_loop_inputs()
    model_schedule = [
        {"task_id": "task-1", "subtask_id": "a1", "start": "2026-01-01T09:00:00Z", "end": "2026-01-01T09:30:00Z"},
        {"task_id": "task-1", "subtask_id": "a2", "start": "2026-01-01T09:30:00", "end": "2026-01-01T10:00:00"},
        {"task_id": "task-2", "subtask_id": "b1", "start": "2026-01-01T10:00:00", "end": "2026-01-01T10:30:00"},
        {"task_id": "task-2", "subtask_id": "b2", "start": "2026-01-01T10:30:00", "end": "2026-01-01T11:00:00"},
    ]
    expected_schedule = [
        {
            **model_schedule[0],
            "start": "2026-01-01T09:00:00",
            "end": "2026-01-01T09:30:00",
        },
        *model_schedule[1:],
    ]

    class FakeModels:
        calls = 0

        def generate_content(self, **kwargs):
            self.calls += 1
            declarations = kwargs["config"].tools[0].function_declarations
            propose = next(item for item in declarations if item.name == "propose_schedule")
            assert propose.parameters.required == ["schedule"]
            return _schedule_tool_response("propose_schedule", {"schedule": model_schedule})

    models = FakeModels()
    monkeypatch.setattr(planner, "_get_tool_loop_client", lambda: SimpleNamespace(models=models))
    result = await ScheduleGenerationAgent().run(*_schedule_tool_run_args(task_plans, free_slots))

    assert result.success
    assert models.calls == 1
    assert result.metadata["tool_loop_iterations"] == 1
    assert result.metadata["schedule_source"] == "model"
    actual_schedule = [
        {
            "task_id": task_plan["task_id"],
            "subtask_id": subtask["subtask_id"],
            "start": subtask["scheduled_start"],
            "end": subtask["scheduled_end"],
        }
        for task_plan in result.output_data["plan"]["task_plans"]
        for subtask in task_plan["subtasks"]
    ]
    assert actual_schedule == expected_schedule
    assert not result.output_data["plan"]["task_plans"][0]["subtasks"][0][
        "scheduled_start"
    ].endswith("Z")


@pytest.mark.asyncio
async def test_schedule_tool_loop_rejects_duration_shorter_than_estimate(monkeypatch):
    from types import SimpleNamespace

    import agents.planning.planner_agent as planner

    monkeypatch.setenv("AGENT_TOOL_LOOP_ENABLED", "true")
    task_plans = [
        TaskPlanSchema(
            task_id="long-task",
            task_title="Long task",
            subtasks=[
                SubtaskSchema(
                    subtask_id="long-subtask",
                    task_id="long-task",
                    title="Long subtask",
                    estimated_minutes=120,
                )
            ],
        )
    ]
    free_slots = [
        FreeSlotItem(
            start=datetime(2026, 1, 1, 9),
            end=datetime(2026, 1, 1, 9, 5),
            duration_minutes=5,
            date_str="2026-01-01",
        )
    ]
    short_schedule = [
        {
            "task_id": "long-task",
            "subtask_id": "long-subtask",
            "start": "2026-01-01T09:00:00",
            "end": "2026-01-01T09:05:00",
        }
    ]

    class FakeModels:
        calls = 0
        conflict_result = ""

        def generate_content(self, **kwargs):
            self.calls += 1
            if self.calls == 1:
                return _schedule_tool_response(
                    "propose_schedule",
                    {"schedule": short_schedule},
                )
            self.conflict_result = str(kwargs["contents"][-1].model_dump(mode="json"))
            return _schedule_text_response()

    models = FakeModels()
    monkeypatch.setattr(planner, "_get_tool_loop_client", lambda: SimpleNamespace(models=models))
    result = await ScheduleGenerationAgent().run(
        *_schedule_tool_run_args(task_plans, free_slots)
    )

    assert result.success
    assert models.calls == 2
    assert "estimated 120 minutes" in models.conflict_result
    assert result.metadata["schedule_source"] == "deterministic_fallback"
    fallback_subtask = result.output_data["plan"]["task_plans"][0]["subtasks"][0]
    assert fallback_subtask["estimated_minutes"] == 120
    assert fallback_subtask["scheduled_start"] is None


@pytest.mark.asyncio
async def test_schedule_tool_loop_revises_conflicting_proposal(monkeypatch):
    from types import SimpleNamespace

    import agents.planning.planner_agent as planner

    monkeypatch.setenv("AGENT_TOOL_LOOP_ENABLED", "true")
    task_plans, free_slots = _schedule_tool_loop_inputs()
    conflicting_schedule = [
        {"task_id": "task-1", "subtask_id": "a1", "start": "2026-01-01T09:00:00", "end": "2026-01-01T09:30:00"},
        {"task_id": "task-1", "subtask_id": "a2", "start": "2026-01-01T09:15:00", "end": "2026-01-01T09:45:00"},
        {"task_id": "task-2", "subtask_id": "b1", "start": "2026-01-01T10:00:00", "end": "2026-01-01T10:30:00"},
        {"task_id": "task-2", "subtask_id": "b2", "start": "2026-01-01T10:30:00", "end": "2026-01-01T11:00:00"},
    ]
    corrected_schedule = [
        {"task_id": "task-1", "subtask_id": "a1", "start": "2026-01-01T09:00:00", "end": "2026-01-01T09:30:00"},
        {"task_id": "task-1", "subtask_id": "a2", "start": "2026-01-01T09:30:00", "end": "2026-01-01T10:00:00"},
        {"task_id": "task-2", "subtask_id": "b1", "start": "2026-01-01T10:00:00", "end": "2026-01-01T10:30:00"},
        {"task_id": "task-2", "subtask_id": "b2", "start": "2026-01-01T10:30:00", "end": "2026-01-01T11:00:00"},
    ]

    class FakeModels:
        calls = 0

        def generate_content(self, **kwargs):
            self.calls += 1
            if self.calls == 1:
                return _schedule_tool_response(
                    "propose_schedule",
                    {"schedule": conflicting_schedule},
                )
            previous_tool_result = kwargs["contents"][-1].model_dump(mode="json")
            assert "overlap" in str(previous_tool_result)
            return _schedule_tool_response(
                "propose_schedule",
                {"schedule": corrected_schedule},
            )

    models = FakeModels()
    monkeypatch.setattr(planner, "_get_tool_loop_client", lambda: SimpleNamespace(models=models))
    result = await ScheduleGenerationAgent().run(*_schedule_tool_run_args(task_plans, free_slots))

    assert result.success
    assert models.calls == 2
    assert result.metadata["tool_loop_iterations"] == 2
    assert result.metadata["schedule_source"] == "model"
    assert result.output_data["plan"]["task_plans"][1]["subtasks"][0]["scheduled_start"] == (
        "2026-01-01T10:00:00"
    )


@pytest.mark.asyncio
async def test_schedule_tool_loop_falls_back_after_five_invalid_proposals(monkeypatch):
    from types import SimpleNamespace

    import agents.planning.planner_agent as planner
    import agents.planning.schemas as planning_schemas

    class FixedDateTime(datetime):
        @classmethod
        def utcnow(cls):
            return cls(2026, 1, 1, 8)

    monkeypatch.setattr(planning_schemas, "datetime", FixedDateTime)
    monkeypatch.setattr(planner, "uuid4", lambda: "fixed-plan-id")
    task_plans, free_slots = _schedule_tool_loop_inputs()
    context, input_data = _schedule_tool_run_args(task_plans, free_slots)

    monkeypatch.setenv("AGENT_TOOL_LOOP_ENABLED", "false")
    deterministic_result = await ScheduleGenerationAgent().run(context, input_data)

    monkeypatch.setenv("AGENT_TOOL_LOOP_ENABLED", "true")
    invalid_schedule = [
        {"task_id": "task-1", "subtask_id": "a1", "start": "2026-01-01T12:00:00", "end": "2026-01-01T12:30:00"},
        {"task_id": "task-1", "subtask_id": "a2", "start": "2026-01-01T12:30:00", "end": "2026-01-01T13:00:00"},
        {"task_id": "task-2", "subtask_id": "b1", "start": "2026-01-01T13:00:00", "end": "2026-01-01T13:30:00"},
        {"task_id": "task-2", "subtask_id": "b2", "start": "2026-01-01T13:30:00", "end": "2026-01-01T14:00:00"},
    ]

    class FakeModels:
        calls = 0

        def generate_content(self, **kwargs):
            self.calls += 1
            assert kwargs["contents"]
            return _schedule_tool_response(
                "propose_schedule",
                {"schedule": invalid_schedule},
            )

    models = FakeModels()
    monkeypatch.setattr(planner, "_get_tool_loop_client", lambda: SimpleNamespace(models=models))
    result = await ScheduleGenerationAgent().run(context, input_data)

    assert result.success
    assert models.calls == 5
    assert result.metadata["tool_loop_iterations"] == 5
    assert result.metadata["schedule_source"] == "deterministic_fallback"
    assert result.output_data["plan"] == deterministic_result.output_data["plan"]


@pytest.mark.asyncio
async def test_schedule_tool_loop_rejects_interleaved_task_order(monkeypatch):
    from types import SimpleNamespace

    import agents.planning.planner_agent as planner

    monkeypatch.setenv("AGENT_TOOL_LOOP_ENABLED", "true")
    task_plans, free_slots = _schedule_tool_loop_inputs()
    interleaved_schedule = [
        {"task_id": "task-1", "subtask_id": "a1", "start": "2026-01-01T09:00:00", "end": "2026-01-01T09:30:00"},
        {"task_id": "task-2", "subtask_id": "b1", "start": "2026-01-01T09:30:00", "end": "2026-01-01T10:00:00"},
        {"task_id": "task-1", "subtask_id": "a2", "start": "2026-01-01T10:00:00", "end": "2026-01-01T10:30:00"},
        {"task_id": "task-2", "subtask_id": "b2", "start": "2026-01-01T10:30:00", "end": "2026-01-01T11:00:00"},
    ]

    class FakeModels:
        calls = 0
        conflict_result = ""

        def generate_content(self, **kwargs):
            self.calls += 1
            if self.calls == 1:
                return _schedule_tool_response(
                    "propose_schedule",
                    {"schedule": interleaved_schedule},
                )
            self.conflict_result = str(kwargs["contents"][-1].model_dump(mode="json"))
            return _schedule_text_response()

    models = FakeModels()
    monkeypatch.setattr(planner, "_get_tool_loop_client", lambda: SimpleNamespace(models=models))
    result = await ScheduleGenerationAgent().run(*_schedule_tool_run_args(task_plans, free_slots))

    assert result.success
    assert models.calls == 2
    assert "order" in models.conflict_result.lower()
    assert result.metadata["schedule_source"] == "deterministic_fallback"


@pytest.mark.asyncio
async def test_schedule_tool_loop_falls_back_for_unapproved_tool(monkeypatch):
    from types import SimpleNamespace

    import agents.planning.planner_agent as planner

    monkeypatch.setenv("AGENT_TOOL_LOOP_ENABLED", "true")
    task_plans, free_slots = _schedule_tool_loop_inputs()

    class FakeModels:
        calls = 0

        def generate_content(self, **kwargs):
            self.calls += 1
            return _schedule_tool_response("unapproved_tool", {})

    models = FakeModels()
    monkeypatch.setattr(planner, "_get_tool_loop_client", lambda: SimpleNamespace(models=models))
    result = await ScheduleGenerationAgent().run(
        *_schedule_tool_run_args(task_plans, free_slots)
    )

    assert result.success
    assert models.calls == 1
    assert result.metadata["tool_loop_iterations"] == 1
    assert result.metadata["schedule_source"] == "deterministic_fallback"


@pytest.mark.asyncio
async def test_schedule_tool_loop_does_not_create_client_when_disabled(monkeypatch):
    import agents.planning.planner_agent as planner

    monkeypatch.setenv("AGENT_TOOL_LOOP_ENABLED", "false")
    task_plans, free_slots = _schedule_tool_loop_inputs()

    def fail_if_client_created():
        pytest.fail("Gemini client should not be created when the tool loop is disabled")

    monkeypatch.setattr(planner, "_get_tool_loop_client", fail_if_client_created)
    result = await ScheduleGenerationAgent().run(
        *_schedule_tool_run_args(task_plans, free_slots)
    )

    assert result.success
    assert "tool_loop_iterations" not in result.metadata
    assert "schedule_source" not in result.metadata


@pytest.mark.asyncio
async def test_sequential_scheduler_advises_mixed_only_when_deadline_is_infeasible(monkeypatch):
    monkeypatch.setenv("AGENT_TOOL_LOOP_ENABLED", "false")
    task_plans = [
        TaskPlanSchema(
            task_id="task-1",
            task_title="Task 1",
            task_deadline="2026-01-01T09:15:00",
            subtasks=[
                SubtaskSchema(
                    subtask_id="a1",
                    task_id="task-1",
                    title="A1",
                    estimated_minutes=30,
                )
            ],
        )
    ]
    free_slots = [
        FreeSlotItem(
            start=datetime(2026, 1, 1, 9),
            end=datetime(2026, 1, 1, 12),
            duration_minutes=180,
            date_str="2026-01-01",
        )
    ]
    context = ExecutionContext(
        user_id="fixed-user",
        session_id="fixed-session",
        execution_id="fixed-execution",
        metadata=ExecutionMetadata(execution_id="fixed-execution"),
    )
    infeasible = await ScheduleGenerationAgent().run(
        context,
        {"task_plans": task_plans, "free_slots": free_slots},
    )
    expected = generate_global_plan("fixed-user", task_plans, free_slots, 60)

    assert infeasible.output_data["plan"]["task_plans"] == [
        task_plan.model_dump(mode="json") for task_plan in expected.task_plans
    ]
    assert infeasible.output_data["replan_suggestion"] == {
        "reason": "One or more tasks cannot meet their deadlines in the sequential schedule.",
        "suggested_mode": "mixed",
    }

    feasible = await ScheduleGenerationAgent().run(
        context,
        {
            "task_plans": [
                task_plans[0].model_copy(update={"task_deadline": "2026-01-01T12:00:00"})
            ],
            "free_slots": free_slots,
        },
    )
    assert "replan_suggestion" not in feasible.output_data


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
