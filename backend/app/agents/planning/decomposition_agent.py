from __future__ import annotations
import json
import logging
import os
import asyncio
from typing import Dict, List, Optional
from uuid import uuid4

from agent_runtime.base.agent import BaseRuntimeAgent
from agent_runtime.orchestrator.registry import register_agent
from agent_runtime.schemas.models import AgentResponse, ExecutionContext
from agents.planning.schemas import SubtaskSchema
from agents.planning.schemas import DecompositionInput, DecompositionOutput

logger = logging.getLogger("agents.planning.decomposition")

MAX_SUBTASKS = 8
_MODEL = os.getenv("PLANNING_DECOMP_MODEL", "gemini-2.5-flash")
_client = None


def _get_client():
    global _client
    if _client is not None:
        return _client
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        return None
    try:
        from google import genai
        _client = genai.Client(api_key=api_key)
        return _client
    except Exception as exc:
        logger.error(f"Gemini init failed: {exc}")
        return None


def _build_prompt(task: Dict, user_context: Optional[Dict] = None) -> str:
    deadline_line = f"Deadline: {task.get('deadline', 'None')}"
    return (
        f"You are a task planning assistant. Decompose this task into concrete, ordered, actionable subtasks.\n\n"
        f"Task: {task.get('title', 'Untitled')}\n"
        f"Description: {task.get('description', '')}\n"
        f"{deadline_line}\n"
        f"Priority: {task.get('priority', 'medium')}\n"
        f"Estimated total hours: {task.get('estimated_hours', 1.0)}\n\n"
        f"User planning context: {json.dumps(user_context or {})}\n"
        f"Use only supplied context when relevant; do not assume missing preferences.\n\n"
        f"Return ONLY a JSON object with this exact structure (no markdown, no extra text):\n"
        f'{{"subtasks": [{{"title": "...", "description": "...", "estimated_minutes": 30}}]}}\n\n'
        f"Rules:\n"
        f"- Maximum {MAX_SUBTASKS} subtasks\n"
        f"- Be very particular and critically analyse how much time it would take for each subtask as a human being who would be doing it in real and if you make a mistake it will take more time to correct it\n"
        f"- Each subtask completable in 15–120 minutes\n"
        f"- estimated_minutes must be an integer between 15 and 120\n"
        f"- Subtasks must be logically ordered (earlier ones enable later ones)\n"
        f"- Be specific and actionable"
    )


def _fallback(task: Dict) -> List[SubtaskSchema]:
    total_min = int((task.get("estimated_hours") or 1.0) * 60)
    session_min = max(30, min(90, total_min))
    return [SubtaskSchema(
        subtask_id=str(uuid4()),
        task_id=task.get("id", ""),
        title=f"Work on: {task.get('title', 'Task')}",
        description=task.get("description", ""),
        estimated_minutes=session_min,
        order=0,
    )]



def decompose_task(
    task: Dict,
    user_context: Optional[Dict] = None,
) -> List[SubtaskSchema]:
    client = _get_client()
    if not client:
        return _fallback(task)
    try:
        response = client.models.generate_content(
            model=_MODEL,
            contents=_build_prompt(task, user_context),
        )
        raw = response.text.strip()
        if raw.startswith("```"):
            lines = raw.split("\n")
            raw = "\n".join(lines[1:-1]) if lines[-1].strip() == "```" else "\n".join(lines[1:])
        data = json.loads(raw)
        subtasks_raw = data.get("subtasks", [])
        result = []
        for i, s in enumerate(subtasks_raw[:MAX_SUBTASKS]):
            result.append(SubtaskSchema(
                subtask_id=str(uuid4()),
                task_id=task.get("id", ""),
                title=str(s.get("title", "Subtask"))[:200],
                description=str(s.get("description", ""))[:500],
                estimated_minutes=max(15, min(120, int(s.get("estimated_minutes", 30)))),
                order=i,
            ))
        return result if result else _fallback(task)
    except Exception as exc:
        logger.error(f"Decomposition failed for task {task.get('id')}: {exc}")
        return _fallback(task)


def decompose_all_tasks(tasks: List[Dict]) -> Dict[str, List[SubtaskSchema]]:
    return {(task.get("id") or task.get("task_id", "")): decompose_task(task) for task in tasks}


async def decompose_all_tasks_parallel(
    tasks: List[Dict],
    max_concurrency: int = 4,
    user_context: Optional[Dict] = None,
) -> Dict[str, List[SubtaskSchema]]:
    semaphore = asyncio.Semaphore(max_concurrency)

    async def decompose(task: Dict) -> tuple[str, List[SubtaskSchema]]:
        async with semaphore:
            result = await asyncio.to_thread(decompose_task, task, user_context)
        task_id = task.get("id") or task.get("task_id", "")
        return task_id, result

    results = await asyncio.gather(*(decompose(task) for task in tasks))
    return dict(results)


@register_agent("TaskDecompositionAgent")
class TaskDecompositionAgent(BaseRuntimeAgent):
    def __init__(self) -> None:
        super().__init__(
            name="TaskDecompositionAgent",
            description="Breaks independent user tasks into ordered, actionable subtasks.",
            input_schema=DecompositionInput,
            output_schema=DecompositionOutput,
            state_permissions={"*": "r", "subtasks_map": "rw"},
            memory_permissions={"working": "*", "session": "*"},
            retry_policy={"max_retries": 1, "backoff": 1.5},
        )

    async def run(
        self,
        context: ExecutionContext,
        input_data: Dict,
    ) -> AgentResponse:
        request = DecompositionInput.model_validate(input_data)
        result = await decompose_all_tasks_parallel(
            request.tasks,
            user_context=request.user_context,
        )
        return AgentResponse(
            success=True,
            output_data={
                "subtasks_map": {
                    task_id: [subtask.model_dump(mode="json") for subtask in subtasks]
                    for task_id, subtasks in result.items()
                }
            },
            metadata={"mock_confidence": 0.95},
        )
