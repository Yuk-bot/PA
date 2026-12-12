import asyncio
import pytest
from datetime import datetime, timedelta
from types import SimpleNamespace
from pydantic import BaseModel
from typing import Dict, Any, Optional

from agent_runtime import (
    BaseRuntimeAgent,
    AgentRegistry,
    register_agent,
    ADKAdapter,
    ContextBuilder,
    ToolRegistry,
    tool,
    StateManager,
    SessionManager,
    CheckpointManager,
    AdkPlanner,
    InMemoryEventBus,
    WorkingMemory,
    SessionMemory,
    LongTermMemory,
    ExecutionEngine,
    RootOrchestrator
)
from agent_runtime.schemas.models import AgentResponse, EvaluationResult, ExecutionContext, Event
from agent_runtime.schemas.models import ExecutionState
from agent_runtime.evaluator.llm_eval import LlmEvaluator
from agent_runtime.orchestrator.root import _planning_facts
from agents.planning.priority_agent import PriorityPlanningAgent
from agents.planning.schemas import FreeSlotItem, SubtaskSchema

# ================= MOCK AGENTS =================

class MockInputSchema(BaseModel):
    input_text: str

class MockOutputSchema(BaseModel):
    result_text: str

@register_agent("MockTestAgent")
class MockTestAgent(BaseRuntimeAgent):
    def __init__(self) -> None:
        super().__init__(
            name="MockTestAgent",
            description="Agent for unit testing",
            input_schema=MockInputSchema,
            output_schema=MockOutputSchema,
            required_tools=["mock_tool"],
            tool_permissions=["mock_tool"],
            state_permissions={"allowed_key": "rw", "*": "r"},
            memory_permissions={"working": "*", "session": "*", "long_term": "*"}
        )

    async def run(self, context: ExecutionContext, input_data: Dict[str, Any]) -> AgentResponse:
        text = input_data.get("input_text", "hello")
        
        # Test tool permission call
        has_tool = any(t.name == "mock_tool" for t in ToolRegistry.get_authorized_tools(self.tool_permissions))
        
        return AgentResponse(
            success=True,
            output_data={"result_text": f"{text}_processed", "has_tool": has_tool},
            metadata={"mock_confidence": 0.95}
        )

@register_agent("MockDelegateAgent")
class MockDelegateAgent(BaseRuntimeAgent):
    def __init__(self) -> None:
        super().__init__(
            name="MockDelegateAgent",
            description="Test agent used to verify direct delegation.",
            output_schema=MockOutputSchema,
            state_permissions={"*": "r"},
            memory_permissions={},
            retry_policy={"max_retries": 0, "backoff": 1.0},
        )

    async def run(self, context: ExecutionContext, input_data: Dict[str, Any]) -> AgentResponse:
        return AgentResponse(
            success=True,
            output_data={"result_text": "delegated", "delegate_result": True},
            metadata={"mock_confidence": 0.95},
        )


# ================= MOCK TOOLS =================

@tool(name="mock_tool", description="A mock tool for verification testing")
def mock_tool(val: str) -> str:
    return f"mocked_{val}"

# ================= VERIFICATION TESTS =================

@pytest.mark.asyncio
async def test_agent_registry_and_adapter() -> None:
    # 1. Verification of Agent Registry
    agent_cls = AgentRegistry.get_agent_class("MockTestAgent")
    assert agent_cls is not None
    assert agent_cls == MockTestAgent

    agent_instance = agent_cls()
    assert agent_instance.name == "MockTestAgent"

    # 2. ADK Adapter translations
    adapter = ADKAdapter(agent_instance)
    assert adapter.name == "MockTestAgent"
    assert adapter.description == "Agent for unit testing"

@pytest.mark.asyncio
async def test_context_builder_and_permissions() -> None:
    agent = MockTestAgent()
    
    state_data = {"allowed_key": "valid_value", "secret_key": "shh"}
    working_mem = {"key1": "w1"}
    session_mem = {"key2": "s1"}
    long_term_mem = {"key3": "l1"}

    # Build filtered context
    built = ContextBuilder.build(
        user_id="test_user",
        session_id="test_sess",
        agent=agent,
        state_data=state_data,
        working_memory=working_mem,
        session_memory=session_mem,
        long_term_memory=long_term_mem
    )

    # Preserve the existing behavior: a wildcard read grant includes every key.
    assert "allowed_key" in built["state"].state_data
    assert "secret_key" in built["state"].state_data
    
    # Tool mock_tool must be returned because it is in tool permissions
    tools = built["tools"]
    assert len(tools) > 0
    assert any(t.name == "mock_tool" for t in tools)

@pytest.mark.asyncio
async def test_state_manager_mutations() -> None:
    state_data = {"allowed_key": "value"}
    mgr = StateManager("test_session", state_data)
    
    # Authorized rw key
    agent_permissions = {"allowed_key": "rw"}
    assert mgr.get("allowed_key", agent_permissions) == "value"
    mgr.set("allowed_key", "new_value", agent_permissions)
    assert mgr.get("allowed_key", agent_permissions) == "new_value"

    # Unauthorized key write should raise PermissionError
    unauthorized_permissions = {"allowed_key": "r"}
    with pytest.raises(PermissionError):
        mgr.set("allowed_key", "bad_write", unauthorized_permissions)

@pytest.mark.asyncio
async def test_event_bus() -> None:
    bus = InMemoryEventBus()
    received_events = []

    async def mock_handler(event: Event) -> None:
        received_events.append(event)

    await bus.subscribe("MockEvent", mock_handler)
    
    test_event = Event(event_id="e1", event_name="MockEvent", payload={"data": 123})
    await bus.publish(test_event)

    assert len(received_events) == 1
    assert received_events[0].payload["data"] == 123

    # Unsubscribe check
    await bus.unsubscribe("MockEvent", mock_handler)
    await bus.publish(test_event)
    assert len(received_events) == 1

@pytest.mark.asyncio
async def test_execution_engine_and_evaluators() -> None:
    engine = ExecutionEngine()
    agent = MockTestAgent()

    state_data = {"allowed_key": "val"}
    
    res = await engine.execute_agent(
        agent=agent,
        user_id="test_user",
        session_id="test_sess",
        input_data={"input_text": "pytest"},
        state_data=state_data,
        working_memory={},
        session_memory={},
        long_term_memory={}
    )

    assert res.success is True
    assert res.output_data["result_text"] == "pytest_processed"
    assert res.output_data["has_tool"] is True


@pytest.mark.asyncio
async def test_llm_evaluator_not_called_by_default(monkeypatch) -> None:
    monkeypatch.delenv("AGENT_LLM_EVAL_ENABLED", raising=False)
    engine = ExecutionEngine()

    async def fail_if_called(*_args):
        raise AssertionError("LLM evaluator should be disabled by default")

    monkeypatch.setattr(engine.llm_evaluator, "evaluate", fail_if_called)
    result = await engine.execute_agent(
        agent=MockTestAgent(),
        user_id="test_user",
        session_id="test_sess",
        input_data={"input_text": "pytest"},
        state_data={},
        working_memory={},
        session_memory={},
        long_term_memory={},
    )

    assert result.success is True


@pytest.mark.asyncio
async def test_llm_evaluator_runs_when_enabled(monkeypatch) -> None:
    monkeypatch.setenv("AGENT_LLM_EVAL_ENABLED", "true")
    engine = ExecutionEngine()
    calls = []

    async def record_call(*_args):
        calls.append(True)
        return EvaluationResult(is_valid=True, score=1.0, feedback="ok")

    monkeypatch.setattr(engine.llm_evaluator, "evaluate", record_call)
    result = await engine.execute_agent(
        agent=MockTestAgent(),
        user_id="test_user",
        session_id="test_sess",
        input_data={"input_text": "pytest"},
        state_data={},
        working_memory={},
        session_memory={},
        long_term_memory={},
    )

    assert result.success is True
    assert calls == [True]


@pytest.mark.asyncio
async def test_llm_evaluator_serializes_datetime_and_pydantic_inputs() -> None:
    evaluator = LlmEvaluator()
    evaluator._client = None
    from agents.planning.schemas import SubtaskSchema, TaskPlanSchema

    result = await evaluator.evaluate(
        agent=MockTestAgent(),
        agent_input={
            "created_at": datetime(2026, 12, 4, 12, 0),
            "task_plans": [
                TaskPlanSchema(
                    task_id="task-1",
                    task_title="Prepare a presentation",
                    subtasks=[
                        SubtaskSchema(
                            task_id="task-1",
                            title="Draft outline",
                        )
                    ],
                )
            ],
        },
        agent_output=AgentResponse(
            success=True,
            output_data={"result_text": "processed"},
            metadata={"mock_confidence": 0.95},
        ),
    )

    assert result.is_valid is True


@pytest.mark.asyncio
async def test_priority_agent_result_survives_llm_date_rejection(monkeypatch) -> None:
    monkeypatch.setenv("AGENT_LLM_EVAL_ENABLED", "true")
    engine = ExecutionEngine()

    async def reject_quality(*_args):
        return EvaluationResult(
            is_valid=False,
            score=0.0,
            feedback="December slots are before the June deadline.",
        )

    engine.llm_evaluator.evaluate = reject_quality
    agent = PriorityPlanningAgent()
    agent.retry_policy = {"max_retries": 0, "backoff": 1.0}
    slot_start = datetime(2026, 12, 6, 9)

    result = await engine.execute_agent(
        agent=agent,
        user_id="test-user",
        session_id="test-session",
        input_data={
            "tasks": [{"id": "task-1", "title": "Overdue task", "deadline": "2026-06-30"}],
            "subtasks_map": {
                "task-1": [
                    SubtaskSchema(task_id="task-1", title="Work", estimated_minutes=60)
                ]
            },
            "free_slots": [
                FreeSlotItem(
                    start=slot_start,
                    end=slot_start + timedelta(hours=9),
                    duration_minutes=540,
                    date_str="2026-12-06",
                )
            ],
            "timezone_str": "UTC",
        },
        state_data={},
        working_memory={},
        session_memory={},
        long_term_memory={},
    )

    assert result.success
    task_plan = result.output_data["task_plans"][0]
    assert task_plan["can_complete_on_time"] is False
    assert "only 0.0h of free working hours remain" in task_plan["warning"]


class _FakePlanner:
    async def plan_steps(self, context, state, workflow=None):
        return ["MockTestAgent"]

    async def should_stop_early(self, context, state, current_agent, output_data):
        return False

    async def should_delegate(self, context, state, current_agent, output_data):
        if current_agent == "MockTestAgent":
            return "MockDelegateAgent"
        return None

    async def get_next_branch(self, context, state, current_agent, output_data):
        return None


class _FakeSessionManager:
    def __init__(self):
        self.requested_session_ids = []

    async def get_session(self, user_id, session_id):
        self.requested_session_ids.append(session_id)
        return None

    async def create_session(self, app_name, user_id, session_id, current_workflow=None):
        from agent_runtime.session.manager import SessionData

        return SessionData(id=session_id, app_name=app_name, user_id=user_id)


class _FakeCheckpointManager:
    async def get_latest_checkpoint(self, user_id, session_id, run_id=None):
        return None

    async def save_checkpoint(self, **kwargs):
        return None


class _FakeLongTermMemory:
    async def get(self, user_id, session_id, key):
        return None

    async def get_all(self, user_id, session_id):
        return {}


@pytest.mark.asyncio
async def test_root_orchestrator_delegates_to_requested_agent(monkeypatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "")
    loaded_state_sessions = []

    async def load_state(user_id, session_id, run_id=None):
        loaded_state_sessions.append(session_id)
        return StateManager(session_id, {}, run_id=run_id)

    async def save_state(self, user_id):
        return None

    monkeypatch.setattr(StateManager, "load_from_db", staticmethod(load_state))
    monkeypatch.setattr(StateManager, "save_to_db", save_state)
    session_manager = _FakeSessionManager()
    orchestrator = RootOrchestrator(
        planner=_FakePlanner(),
        session_manager=session_manager,
        checkpoint_manager=_FakeCheckpointManager(),
        long_term_memory=_FakeLongTermMemory(),
    )

    async def record_progress(_event):
        return None

    with orchestrator.progress_scope(
        record_progress,
        run_id="test_run",
        session_id="scoped_session",
    ):
        res = await orchestrator.execute_workflow(
            user_id="test_user",
            app_name="unit_test_app",
            session_id="test_sess_id",
            input_data={"input_text": "orchestrated_flow"},
            workflow="inbox_sync",
            run_id="test_run",
        )

    assert res.success is True
    assert res.output_data["result_text"] == "delegated"
    assert res.output_data["delegate_result"] is True
    assert res.metadata["run_id"] == "test_run"
    assert session_manager.requested_session_ids == ["scoped_session"]
    assert loaded_state_sessions == ["scoped_session"]


@pytest.mark.asyncio
async def test_planner_rejects_invalid_model_order_and_uses_fallback(monkeypatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("AGENT_PLANNER_LLM_ENABLED", "true")
    import agents.planning  # noqa: F401

    class FakeModels:
        def generate_content(self, **kwargs):
            function_call = SimpleNamespace(
                name="select_workflow_steps",
                args={"steps": ["ScheduleGenerationAgent", "PriorityAgent"]},
            )
            part = SimpleNamespace(function_call=function_call)
            content = SimpleNamespace(parts=[part])
            candidate = SimpleNamespace(content=content)
            return SimpleNamespace(candidates=[candidate])

    planner = AdkPlanner()
    planner._client = SimpleNamespace(models=FakeModels())
    state = ExecutionState(session_id="test", state_data={})

    steps = await planner.plan_steps(None, state, "schedule_plan")

    assert steps == ["PriorityAgent", "ScheduleGenerationAgent"]


@pytest.mark.asyncio
async def test_planner_uses_current_planning_facts_to_skip_completed_steps(monkeypatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "")
    import agents.planning  # noqa: F401
    planner = AdkPlanner()

    pending = await planner.plan_steps(
        None,
        ExecutionState(session_id="test", state_data={}),
        "generate_plan",
    )
    existing_work = await planner.plan_steps(
        None,
        ExecutionState(
            session_id="test",
            state_data={
                "planning_facts": {
                    "has_subtasks": True,
                    "priority_scores_current": True,
                }
            },
        ),
        "generate_plan",
    )
    mixed = await planner.plan_steps(
        None,
        ExecutionState(
            session_id="test",
            state_data={
                "planning_facts": {
                    "has_subtasks": True,
                    "priority_scores_current": True,
                }
            },
        ),
        "mixed_schedule",
    )

    assert pending == [
        "TaskDecompositionAgent",
        "PriorityAgent",
        "ScheduleGenerationAgent",
    ]
    assert existing_work == ["ScheduleGenerationAgent"]
    assert mixed == ["EngagementPlanner"]


@pytest.mark.asyncio
async def test_planner_failed_model_call_uses_state_based_fallback(monkeypatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("AGENT_PLANNER_LLM_ENABLED", "true")
    import agents.planning  # noqa: F401

    class FailedModels:
        def generate_content(self, **kwargs):
            raise RuntimeError("model unavailable")

    planner = AdkPlanner()
    planner._client = SimpleNamespace(models=FailedModels())
    state = ExecutionState(
        session_id="test",
        state_data={
            "planning_facts": {
                "has_subtasks": True,
                "priority_scores_current": False,
            }
        },
    )

    steps = await planner.plan_steps(None, state, "generate_plan")

    assert steps == ["PriorityAgent", "ScheduleGenerationAgent"]


@pytest.mark.asyncio
async def test_planner_cannot_switch_sequential_workflow_to_mixed(monkeypatch) -> None:
    monkeypatch.setenv("AGENT_PLANNER_LLM_ENABLED", "true")
    import agents.planning  # noqa: F401

    class FakeModels:
        def generate_content(self, **kwargs):
            function_call = SimpleNamespace(
                name="select_workflow_steps",
                args={"steps": ["EngagementPlanner"]},
            )
            return SimpleNamespace(
                candidates=[
                    SimpleNamespace(
                        content=SimpleNamespace(
                            parts=[SimpleNamespace(function_call=function_call)]
                        )
                    )
                ]
            )

    planner = AdkPlanner()
    planner._client = SimpleNamespace(models=FakeModels())

    steps = await planner.plan_steps(
        None,
        ExecutionState(session_id="test", state_data={}),
        "schedule_plan",
    )

    assert steps == ["PriorityAgent", "ScheduleGenerationAgent"]


@pytest.mark.asyncio
async def test_planner_removes_state_completed_steps_from_model_choice(monkeypatch) -> None:
    monkeypatch.setenv("AGENT_PLANNER_LLM_ENABLED", "true")
    import agents.planning  # noqa: F401

    class FakeModels:
        def generate_content(self, **kwargs):
            function_call = SimpleNamespace(
                name="select_workflow_steps",
                args={
                    "steps": [
                        "TaskDecompositionAgent",
                        "PriorityAgent",
                        "ScheduleGenerationAgent",
                    ]
                },
            )
            return SimpleNamespace(
                candidates=[
                    SimpleNamespace(
                        content=SimpleNamespace(
                            parts=[SimpleNamespace(function_call=function_call)]
                        )
                    )
                ]
            )

    planner = AdkPlanner()
    planner._client = SimpleNamespace(models=FakeModels())
    state = ExecutionState(
        session_id="test",
        state_data={
            "planning_facts": {
                "has_subtasks": True,
                "priority_scores_current": True,
            }
        },
    )

    steps = await planner.plan_steps(None, state, "generate_plan")

    assert steps == ["ScheduleGenerationAgent"]


@pytest.mark.asyncio
async def test_planner_gemini_not_called_by_default(monkeypatch) -> None:
    monkeypatch.delenv("AGENT_PLANNER_LLM_ENABLED", raising=False)
    import agents.planning  # noqa: F401

    class FailedModels:
        def generate_content(self, **kwargs):
            raise AssertionError("Planner Gemini should be disabled by default")

    planner = AdkPlanner()
    planner._client = SimpleNamespace(models=FailedModels())
    state = ExecutionState(session_id="test", state_data={})

    steps = await planner.plan_steps(None, state, "generate_plan")

    assert steps == [
        "TaskDecompositionAgent",
        "PriorityAgent",
        "ScheduleGenerationAgent",
    ]


@pytest.mark.asyncio
async def test_planner_default_steps_skip_completed_steps_without_model(monkeypatch) -> None:
    monkeypatch.delenv("AGENT_PLANNER_LLM_ENABLED", raising=False)
    import agents.planning  # noqa: F401

    class FailedModels:
        def generate_content(self, **kwargs):
            raise AssertionError("Planner Gemini should be disabled by default")

    planner = AdkPlanner()
    planner._client = SimpleNamespace(models=FailedModels())
    state = ExecutionState(
        session_id="test",
        state_data={
            "planning_facts": {
                "has_subtasks": True,
                "priority_scores_current": True,
            }
        },
    )

    steps = await planner.plan_steps(None, state, "generate_plan")

    assert steps == ["ScheduleGenerationAgent"]


def test_root_collects_current_subtask_and_priority_facts():
    facts = _planning_facts(
        {
            "tasks": [{"id": "task-1"}, {"id": "task-2"}],
            "subtasks_map": {
                "task-1": [{"title": "first"}],
                "task-2": [{"title": "second"}],
            },
            "priority_scores": {"task-1": 0.8, "task-2": 0.6},
        },
        {},
    )

    assert facts == {
        "has_subtasks": True,
        "priority_scores_current": True,
    }


@pytest.mark.asyncio
async def test_planner_registers_only_available_workflow_agents(monkeypatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "")
    import agents  # noqa: F401

    state = ExecutionState(session_id="test", state_data={})
    steps = await AdkPlanner().plan_steps(None, state, "generate_plan")

    assert steps == [
        "TaskDecompositionAgent",
        "PriorityAgent",
        "ScheduleGenerationAgent",
    ]

if __name__ == "__main__":
    async def run_all_tests():
        print("=== RUNNING RUNTIME FOUNDATION TESTS ===")
        try:
            await test_agent_registry_and_adapter()
            print("✅ test_agent_registry_and_adapter passed")
            await test_context_builder_and_permissions()
            print("✅ test_context_builder_and_permissions passed")
            await test_state_manager_mutations()
            print("✅ test_state_manager_mutations passed")
            await test_event_bus()
            print("✅ test_event_bus passed")
            await test_execution_engine_and_evaluators()
            print("✅ test_execution_engine_and_evaluators passed")
            with pytest.MonkeyPatch.context() as monkeypatch:
                await test_root_orchestrator_delegates_to_requested_agent(monkeypatch)
            print("✅ test_root_orchestrator_delegates_to_requested_agent passed")
            print("🎉 ALL TESTS PASSED SUCCESSFULLY!")
        except Exception as e:
            import traceback
            print(f"❌ TEST FAILED: {e}")
            traceback.print_exc()

    asyncio.run(run_all_tests())

