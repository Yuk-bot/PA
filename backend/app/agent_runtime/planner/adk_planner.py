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

        if not self._client or len(fallback) < 2:
            return list(fallback)

        try:
            proposed = await asyncio.to_thread(
                self._request_plan,
                workflow_name,
                fallback,
            )
            if self._is_valid_plan(proposed, fallback):
                return proposed
            logger.warning(
                "Gemini proposed an invalid plan for workflow '%s'; using deterministic fallback.",
                workflow_name,
            )
        except Exception:
            logger.exception(
                "Gemini planner failed for workflow '%s'; using deterministic fallback.",
                workflow_name,
            )
        return list(fallback)

    def _request_plan(self, workflow_name: str, allowed_steps: List[str]) -> List[str]:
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
                f"Plan workflow '{workflow_name}'. The required agent steps are "
                f"{allowed_steps}. Return those steps exactly once, in dependency-safe order."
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
    def _is_valid_plan(proposed: List[str], required: List[str]) -> bool:
        if len(proposed) != len(required) or set(proposed) != set(required):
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
