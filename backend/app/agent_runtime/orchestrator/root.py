import logging
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Awaitable, Callable, Dict, Generator, Optional
from uuid import uuid4

from agent_runtime.checkpoint.manager import CheckpointManager
from agent_runtime.execution.engine import ExecutionEngine
from agent_runtime.memory.long_term import LongTermMemory
from agent_runtime.memory.session import SessionMemory
from agent_runtime.memory.working import WorkingMemory
from agent_runtime.orchestrator.registry import AgentRegistry
from agent_runtime.planner.adk_planner import AdkPlanner
from agent_runtime.schemas.models import AgentResponse, Event, ExecutionState
from agent_runtime.session.manager import SessionData, SessionManager
from agent_runtime.state.manager import StateManager
from agent_runtime.events.bus import InMemoryEventBus

logger = logging.getLogger("agent_runtime.orchestrator.root")
ProgressCallback = Callable[[Dict[str, Any]], Awaitable[None]]
_active_progress_callback: ContextVar[Optional[ProgressCallback]] = ContextVar(
    "agent_run_progress_callback",
    default=None,
)
_active_run_id: ContextVar[Optional[str]] = ContextVar(
    "agent_run_id",
    default=None,
)
_active_session_id: ContextVar[Optional[str]] = ContextVar(
    "agent_run_session_id",
    default=None,
)


def _planning_facts(
    input_data: Dict[str, Any],
    state_data: Dict[str, Any],
) -> Dict[str, bool]:
    def value(item: Any, key: str, default: Any = None) -> Any:
        if isinstance(item, dict):
            return item.get(key, default)
        return getattr(item, key, default)

    tasks = input_data.get("tasks") or state_data.get("tasks") or []
    task_ids = [
        value(task, "id") or value(task, "task_id")
        for task in tasks
        if value(task, "id") or value(task, "task_id")
    ]
    task_plans = input_data.get("task_plans") or state_data.get("task_plans")
    subtasks_map = input_data.get("subtasks_map") or state_data.get("subtasks_map")
    plans_by_id = {
        value(task_plan, "task_id"): task_plan
        for task_plan in task_plans or []
        if value(task_plan, "task_id")
    }
    relevant_ids = task_ids or list(plans_by_id)

    if task_plans:
        has_subtasks = bool(relevant_ids) and all(
            bool(value(plans_by_id.get(task_id), "subtasks", []))
            for task_id in relevant_ids
        )
    elif isinstance(subtasks_map, dict):
        relevant_ids = task_ids or list(subtasks_map)
        has_subtasks = bool(relevant_ids) and all(
            bool(subtasks_map.get(task_id)) for task_id in relevant_ids
        )
    else:
        has_subtasks = bool(state_data.get("has_subtasks", False))

    priority_flag = input_data.get(
        "priority_scores_current",
        state_data.get("priority_scores_current"),
    )
    if isinstance(priority_flag, bool):
        priority_scores_current = priority_flag and has_subtasks
    elif task_plans:
        priority_scores_current = bool(relevant_ids) and all(
            isinstance(value(plans_by_id.get(task_id), "priority_score"), (int, float))
            and value(plans_by_id.get(task_id), "priority_score") > 0
            and bool(value(plans_by_id.get(task_id), "subtasks", []))
            for task_id in relevant_ids
        )
    else:
        priority_scores = input_data.get("priority_scores") or state_data.get("priority_scores")
        relevant_ids = task_ids or (list(priority_scores) if isinstance(priority_scores, dict) else [])
        priority_scores_current = (
            isinstance(priority_scores, dict)
            and has_subtasks
            and bool(relevant_ids)
            and all(
                isinstance(priority_scores.get(task_id), (int, float))
                and priority_scores[task_id] > 0
                for task_id in relevant_ids
            )
        )

    return {
        "has_subtasks": has_subtasks,
        "priority_scores_current": priority_scores_current,
    }


class RootOrchestrator:
    def __init__(
        self,
        execution_engine: Optional[ExecutionEngine] = None,
        planner: Optional[AdkPlanner] = None,
        event_bus: Optional[InMemoryEventBus] = None,
        session_manager: Optional[SessionManager] = None,
        checkpoint_manager: Optional[CheckpointManager] = None,
        long_term_memory: Optional[LongTermMemory] = None,
    ) -> None:
        self.engine = execution_engine or ExecutionEngine()
        self.planner = planner or AdkPlanner()
        self.event_bus = event_bus or InMemoryEventBus()
        self.session_manager = session_manager or SessionManager()
        self.checkpoint_manager = checkpoint_manager or CheckpointManager()
        self.long_term_memory = long_term_memory or LongTermMemory()
        self.working_memories: Dict[str, WorkingMemory] = {}
        self.session_memories: Dict[str, SessionMemory] = {}

    async def execute_workflow(
        self,
        user_id: str,
        app_name: str,
        session_id: str,
        input_data: Dict[str, Any],
        resume_from_checkpoint: bool = False,
        workflow: Optional[str] = None,
        run_id: Optional[str] = None,
        progress_callback: Optional[ProgressCallback] = None,
    ) -> AgentResponse:
        progress_callback = progress_callback or _active_progress_callback.get()
        run_id = run_id or _active_run_id.get() or str(uuid4())
        session_id = _active_session_id.get() or session_id
        session: Optional[SessionData] = await self.session_manager.get_session(
            user_id, session_id
        )
        if not session:
            session = await self.session_manager.create_session(
                app_name,
                user_id,
                session_id,
                current_workflow=workflow,
            )

        state_mgr = await StateManager.load_from_db(
            user_id,
            session_id,
            run_id=run_id,
        )
        workflow_name = workflow or state_mgr.to_dict().get("current_workflow", "inbox_sync")
        state_mgr.set_system("current_workflow", workflow_name)
        state_mgr.set_system("run_id", run_id)

        memory_scope_id = f"{user_id}:{session_id}:{run_id}"
        working_mem = self.working_memories.setdefault(memory_scope_id, WorkingMemory())
        session_mem = self.session_memories.setdefault(memory_scope_id, SessionMemory())

        start_step = 0
        workflow_output: Dict[str, Any] = {}
        if resume_from_checkpoint:
            checkpoint = await self.checkpoint_manager.get_latest_checkpoint(
                user_id,
                session_id,
                run_id=run_id,
            )
            if checkpoint:
                state_mgr = StateManager(
                    session_id,
                    checkpoint.state_data,
                    run_id=run_id,
                )
                workflow_output = checkpoint.output_data.copy()
                await working_mem.clear(user_id, memory_scope_id)
                await session_mem.clear(user_id, memory_scope_id)
                for key, value in checkpoint.working_memory.items():
                    await working_mem.set(user_id, memory_scope_id, key, value)
                for key, value in checkpoint.session_memory.items():
                    await session_mem.set(user_id, memory_scope_id, key, value)
                logger.info(
                    "Resuming run '%s' after step '%s'",
                    run_id,
                    checkpoint.step_name,
                )

        state_mgr.set_system(
            "planning_facts",
            _planning_facts(input_data, state_mgr.to_dict()),
        )
        state = ExecutionState(
            session_id=session_id,
            state_data=state_mgr.to_dict(),
        )
        steps = await self.planner.plan_steps(None, state, workflow_name)
        allowed_delegations = {
            step: [steps[index + 1]]
            for index, step in enumerate(steps[:-1])
        }
        state_mgr.set_system("allowed_delegations", allowed_delegations)
        state_mgr.set_system("allowed_branches", {})
        if resume_from_checkpoint and checkpoint:
            if checkpoint.step_name not in steps:
                return AgentResponse(
                    success=False,
                    error=(
                        f"Checkpoint step '{checkpoint.step_name}' is not part of "
                        f"workflow '{workflow_name}'."
                    ),
                    metadata={"run_id": run_id},
                )
            start_step = steps.index(checkpoint.step_name) + 1

        if progress_callback:
            await progress_callback({
                "run_id": run_id,
                "type": "workflow_started",
                "workflow": workflow_name,
                "steps": steps,
            })

        executed_steps: set[str] = set()
        execution_count = 0
        delegation_count = 0
        parent_execution_id = run_id
        index = start_step
        while index < len(steps):
            step_name = steps[index]
            if step_name in executed_steps:
                return AgentResponse(
                    success=False,
                    error=f"Workflow attempted to execute '{step_name}' more than once.",
                    metadata={"run_id": run_id},
                )
            if execution_count >= 10:
                return AgentResponse(
                    success=False,
                    error="Workflow exceeded the maximum of 10 agent executions.",
                    metadata={"run_id": run_id},
                )

            agent_class = AgentRegistry.get_agent_class(step_name)
            if not agent_class:
                return AgentResponse(
                    success=False,
                    error=f"Step Agent '{step_name}' not found in registry.",
                    metadata={"run_id": run_id},
                )
            agent = agent_class()
            agent_input = input_data.copy()
            agent_input.update(workflow_output)

            if progress_callback:
                await progress_callback({
                    "run_id": run_id,
                    "type": "agent_started",
                    "agent": step_name,
                    "step": index + 1,
                    "total_steps": len(steps),
                })

            long_term_data = await self._get_agent_long_term_memory(
                user_id,
                session_id,
                agent.memory_permissions.get("long_term", {}),
            )
            response = await self.engine.execute_agent(
                agent=agent,
                user_id=user_id,
                session_id=session_id,
                input_data=agent_input,
                state_data=state_mgr.to_dict(),
                working_memory=await working_mem.get_all(user_id, memory_scope_id),
                session_memory=await session_mem.get_all(user_id, memory_scope_id),
                long_term_memory=long_term_data,
                parent_execution_id=parent_execution_id,
            )
            execution_count += 1
            if not response.success:
                if progress_callback:
                    await progress_callback({
                        "run_id": run_id,
                        "type": "agent_failed",
                        "agent": step_name,
                        "error": response.error,
                    })
                response.metadata["run_id"] = run_id
                return response

            workflow_output.update(response.output_data)
            executed_steps.add(step_name)
            parent_execution_id = response.metadata.get("execution_id", run_id)

            state_updates = response.output_data.get("state_updates", {})
            if not isinstance(state_updates, dict):
                return AgentResponse(
                    success=False,
                    error=f"Agent '{step_name}' returned invalid state_updates.",
                    metadata={"run_id": run_id},
                )
            try:
                for key, value in state_updates.items():
                    state_mgr.set(key, value, agent.state_permissions)
            except PermissionError as exc:
                logger.error("Agent '%s' attempted an unauthorized state update: %s", step_name, exc)
                return AgentResponse(
                    success=False,
                    error=str(exc),
                    metadata={"run_id": run_id},
                )

            state_mgr.set_system("current_step", step_name)
            state_mgr.set_system("completed_steps", sorted(executed_steps))
            await state_mgr.save_to_db(user_id)
            await self.checkpoint_manager.save_checkpoint(
                user_id=user_id,
                session_id=session_id,
                step_name=step_name,
                state_data=state_mgr.to_dict(),
                working_memory=await working_mem.get_all(user_id, memory_scope_id),
                session_memory=await session_mem.get_all(user_id, memory_scope_id),
                run_id=run_id,
                output_data=workflow_output,
            )

            if progress_callback:
                await progress_callback({
                    "run_id": run_id,
                    "type": "agent_completed",
                    "agent": step_name,
                    "step": index + 1,
                    "total_steps": len(steps),
                })

            state = ExecutionState(session_id=session_id, state_data=state_mgr.to_dict())
            if await self.planner.should_stop_early(None, state, step_name, response.output_data):
                break

            delegate_target = await self.planner.should_delegate(
                None,
                state,
                step_name,
                response.output_data,
            )
            branch_target = await self.planner.get_next_branch(
                None,
                state,
                step_name,
                response.output_data,
            )
            for target in (delegate_target, branch_target):
                if not target:
                    continue
                if target == delegate_target:
                    delegation_count += 1
                    if delegation_count > 3:
                        return AgentResponse(
                            success=False,
                            error="Workflow exceeded the maximum delegation depth of 3.",
                            metadata={"run_id": run_id},
                        )
                if not AgentRegistry.get_agent_class(target):
                    return AgentResponse(
                        success=False,
                        error=f"Requested agent '{target}' is not registered.",
                        metadata={"run_id": run_id},
                    )
                if target in executed_steps:
                    return AgentResponse(
                        success=False,
                        error=f"Workflow delegation cycle detected at '{target}'.",
                        metadata={"run_id": run_id},
                    )
                if execution_count >= 10:
                    return AgentResponse(
                        success=False,
                        error="Workflow exceeded the maximum of 10 agent executions.",
                        metadata={"run_id": run_id},
                    )
                if target in steps[index + 1:]:
                    steps.remove(target)
                steps.insert(index + 1, target)
            index += 1

        await working_mem.clear(user_id, memory_scope_id)
        await session_mem.clear(user_id, memory_scope_id)
        self.working_memories.pop(memory_scope_id, None)
        self.session_memories.pop(memory_scope_id, None)
        if progress_callback:
            await progress_callback({
                "run_id": run_id,
                "type": "workflow_completed",
                "steps_completed": len(executed_steps),
            })
        return AgentResponse(
            success=True,
            output_data=workflow_output,
            metadata={"run_id": run_id},
        )

    async def _get_agent_long_term_memory(
        self,
        user_id: str,
        session_id: str,
        permissions: Any,
    ) -> Dict[str, Any]:
        if permissions == "*" or permissions == ["*"]:
            return await self.long_term_memory.get_all(user_id, session_id)
        if isinstance(permissions, dict):
            if "*" in permissions:
                return await self.long_term_memory.get_all(user_id, session_id)
            keys = [key for key, access in permissions.items() if "r" in access]
        elif isinstance(permissions, list):
            keys = permissions
        else:
            keys = []
        values: Dict[str, Any] = {}
        for key in keys:
            value = await self.long_term_memory.get(user_id, session_id, key)
            if value is not None:
                values[key] = value
        return values

    async def trigger_event(self, event: Event) -> None:
        await self.event_bus.publish(event)

    @contextmanager
    def progress_scope(
        self,
        callback: ProgressCallback,
        run_id: Optional[str] = None,
        session_id: Optional[str] = None,
    ) -> Generator[None, None, None]:
        callback_token = _active_progress_callback.set(callback)
        run_token = _active_run_id.set(run_id)
        session_token = _active_session_id.set(session_id)
        try:
            yield
        finally:
            _active_progress_callback.reset(callback_token)
            _active_run_id.reset(run_token)
            _active_session_id.reset(session_token)


_orchestrator: Optional[RootOrchestrator] = None


def get_root_orchestrator() -> RootOrchestrator:
    global _orchestrator
    if _orchestrator is None:
        _orchestrator = RootOrchestrator()
    return _orchestrator


def get_current_run_id() -> Optional[str]:
    return _active_run_id.get()
