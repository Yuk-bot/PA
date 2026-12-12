import asyncio
import logging
import os
from typing import Any, Dict, List, Optional

from agent_runtime.orchestrator.registry import AgentRegistry
from agent_runtime.schemas.models import ExecutionContext, ExecutionState

logger = logging.getLogger("agent_runtime.planner.adk")

WORKFLOW_STEPS: Dict[str, List[str]] = {
    "inbox_sync": ["InboxIntelligenceAgent"],
    "plan_subtasks": ["TaskDecompositionAgent"],
    "schedule_plan": ["PriorityAgent", "ScheduleGenerationAgent"],
    "generate_plan": [
        "TaskDecompositionAgent",
        "PriorityAgent",
        "ScheduleGenerationAgent",
    ],
    "regenerate_schedule": ["ScheduleGenerationAgent"],
    "mixed_schedule": ["EngagementPlanner"],
}

STEP_DEPENDENCIES = {
    "PriorityAgent": {"TaskDecompositionAgent"},
    "ScheduleGenerationAgent": {"PriorityAgent"},
    "EngagementPlanner": set(),
}


class AdkPlanner:
    """Supervises only registered, workflow-approved agents."""

    def __init__(self) -> None:
        self._client = None
        api_key = os.getenv("GEMINI_API_KEY")
        if api_key:
            try:
                from google import genai

                self._client = genai.Client(api_key=api_key)
            except Exception:
                logger.exception("Could not initialize Gemini workflow planner")

    async def plan_steps(
        self,
        context: Optional[ExecutionContext],
        state: ExecutionState,
        workflow: Optional[str] = None,
    ) -> List[str]:
        workflow_name = workflow or state.state_data.get("current_workflow", "inbox_sync")
        fallback = WORKFLOW_STEPS.get(workflow_name)
        if fallback is None:
            raise ValueError(f"Unsupported workflow '{workflow_name}'.")

        registered = AgentRegistry.get_all_agents()
        if any(name not in registered for name in fallback):
            missing = [name for name in fallback if name not in registered]
            raise ValueError(f"Workflow '{workflow_name}' requires unregistered agents: {missing}")

        facts = state.state_data.get("planning_facts", {})
        if not isinstance(facts, dict):
            facts = {}
        default = self._default_steps(workflow_name, fallback, facts)
        if (
            not self._client
            or len(fallback) < 2
            or os.getenv("AGENT_PLANNER_LLM_ENABLED", "false").strip().lower() not in {"1", "true", "yes", "on"}
        ):
            return default

        try:
            proposed = await asyncio.to_thread(
                self._request_plan,
                workflow_name,
                fallback,
                facts,
            )
            if self._is_valid_plan(proposed, fallback, default, facts):
                return [step for step in proposed if step in default]
            logger.warning(
                "Gemini proposed an invalid plan for workflow '%s'; using deterministic fallback.",
                workflow_name,
            )
        except Exception:
            logger.exception(
                "Gemini planner failed for workflow '%s'; using deterministic fallback.",
                workflow_name,
            )
        return default

    @staticmethod
    def _default_steps(
        workflow_name: str,
        maximum_steps: List[str],
        facts: Dict[str, Any],
    ) -> List[str]:
        if workflow_name not in {"generate_plan", "schedule_plan"}:
            return list(maximum_steps)

        completed = set()
        if facts.get("has_subtasks"):
            completed.add("TaskDecompositionAgent")
        if facts.get("priority_scores_current"):
            completed.add("PriorityAgent")
        return [step for step in maximum_steps if step not in completed]

    def _request_plan(
        self,
        workflow_name: str,
        allowed_steps: List[str],
        facts: Dict[str, Any],
    ) -> List[str]:
        from google.genai import types

        step_schema = types.Schema(
            type=types.Type.ARRAY,
            items=types.Schema(type=types.Type.STRING, enum=allowed_steps),
        )
        declaration = types.FunctionDeclaration(
            name="select_workflow_steps",
            description="Select the approved agents for this workflow in dependency-safe order.",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={"steps": step_schema},
                required=["steps"],
            ),
        )
        tool = types.Tool(function_declarations=[declaration])
        config = types.GenerateContentConfig(
            temperature=0,
            tools=[tool],
            tool_config=types.ToolConfig(
                function_calling_config=types.FunctionCallingConfig(
                    mode="ANY",
                    allowed_function_names=["select_workflow_steps"],
                )
            ),
        )
        response = self._client.models.generate_content(
            model=os.getenv("AGENT_PLANNER_MODEL", "gemini-2.5-flash"),
            contents=(
                f"Choose a dependency-safe subset of the approved steps for workflow "
                f"'{workflow_name}'. Approved steps: {allowed_steps}. Facts about completed "
                f"planning work: {facts}. Keep ScheduleGenerationAgent when it is approved. "
                "Only omit TaskDecompositionAgent when subtasks already exist, and only omit "
                "PriorityAgent when current priority scores already exist. Return each selected "
                "step at most once and in dependency-safe order."
            ),
            config=config,
        )
        for candidate in response.candidates or []:
            content = candidate.content
            if not content:
                continue
            for part in content.parts or []:
                function_call = part.function_call
                if function_call and function_call.name == "select_workflow_steps":
                    args = function_call.args or {}
                    steps = args.get("steps")
                    if isinstance(steps, list) and all(isinstance(step, str) for step in steps):
                        return steps
        raise ValueError("Gemini did not return the required workflow function call.")

    @staticmethod
    def _is_valid_plan(
        proposed: List[str],
        maximum_steps: List[str],
        default_steps: List[str],
        facts: Dict[str, Any],
    ) -> bool:
        if (
            not isinstance(proposed, list)
            or any(not isinstance(step, str) for step in proposed)
            or len(proposed) != len(set(proposed))
            or any(step not in maximum_steps for step in proposed)
            or not set(default_steps).issubset(proposed)
        ):
            return False
        if (
            "TaskDecompositionAgent" in maximum_steps
            and "TaskDecompositionAgent" not in proposed
            and not facts.get("has_subtasks")
        ):
            return False
        if (
            "PriorityAgent" in maximum_steps
            and "PriorityAgent" not in proposed
            and not facts.get("priority_scores_current")
        ):
            return False
        if (
            "ScheduleGenerationAgent" in maximum_steps
            and "ScheduleGenerationAgent" not in proposed
        ):
            return False
        positions = {step: index for index, step in enumerate(proposed)}
        for step, dependencies in STEP_DEPENDENCIES.items():
            if step not in positions:
                continue
            for dependency in dependencies:
                if dependency in positions and positions[dependency] > positions[step]:
                    return False
        return True

    async def should_delegate(
        self,
        context: Optional[ExecutionContext],
        state: ExecutionState,
        current_agent: str,
        output_data: Dict[str, Any],
    ) -> Optional[str]:
        target = output_data.get("delegate_to")
        allowed = state.state_data.get("allowed_delegations", {}).get(current_agent, [])
        if target in allowed and AgentRegistry.get_agent_class(target):
            return target
        return None

    async def should_stop_early(
        self,
        context: Optional[ExecutionContext],
        state: ExecutionState,
        current_agent: str,
        output_data: Dict[str, Any],
    ) -> bool:
        return bool(
            output_data.get("halt_execution")
            or state.state_data.get("halt_all_agents")
        )

    async def get_next_branch(
        self,
        context: Optional[ExecutionContext],
        state: ExecutionState,
        current_agent: str,
        output_data: Dict[str, Any],
    ) -> Optional[str]:
        target = output_data.get("branch_to")
        allowed = state.state_data.get("allowed_branches", {}).get(current_agent, [])
        if target in allowed and AgentRegistry.get_agent_class(target):
            return target
        return None
