import json
import logging
import asyncio
import hashlib
from datetime import datetime, timezone
from typing import Any, Dict, Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from pydantic import BaseModel, Field
from google.api_core.exceptions import AlreadyExists

from db.firebase import firebase_db
from middleware.auth import verify_token
from agent_runtime.orchestrator.root import get_root_orchestrator
from agent_runtime.planner.adk_planner import WORKFLOW_STEPS

logger = logging.getLogger("api.runs")
router = APIRouter(prefix="/api/runs", tags=["Agent Runs"])
MAX_ACTIVE_RUNS_PER_USER = 2
_active_run_counts: Dict[str, int] = {}
_active_runs_lock = asyncio.Lock()


class RunCreateRequest(BaseModel):
    workflow: Literal[
        "inbox_sync",
        "generate_subtasks",
        "generate_plan",
        "schedule_plan",
        "regenerate_plan",
        "generate_mixed_schedule",
    ]
    input_data: Dict[str, Any] = Field(default_factory=dict)
    session_id: Optional[str] = Field(default=None, max_length=128, pattern=r"^[^/]+$")
    idempotency_key: Optional[str] = Field(default=None, max_length=128)


def _run_ref(user_id: str, run_id: str):
    return (
        firebase_db.collection("users")
        .document(user_id)
        .collection("agent_runs")
        .document(run_id)
    )


async def _persist_progress(user_id: str, run_id: str, event: Dict[str, Any]) -> None:
    event_id = str(uuid4())
    _run_ref(user_id, run_id).collection("events").document(event_id).set({
        **event,
        "event_id": event_id,
        "created_at": datetime.now(timezone.utc).timestamp(),
    })
    _run_ref(user_id, run_id).update({
        "updated_at": datetime.now(timezone.utc).timestamp(),
        "current_step": event.get("agent") or event.get("type"),
    })


async def _execute_run(
    user_id: str,
    run_id: str,
    workflow: str,
    session_id: str,
    input_data: Dict[str, Any],
) -> None:
    run_ref = _run_ref(user_id, run_id)
    try:
        run_ref.update({
            "status": "running",
            "updated_at": datetime.now(timezone.utc).timestamp(),
        })
        await _persist_progress(user_id, run_id, {
            "run_id": run_id,
            "type": "workflow_started",
            "workflow": workflow,
        })
        orchestrator = get_root_orchestrator()

        async def record_progress(event: Dict[str, Any]) -> None:
            await _persist_progress(user_id, run_id, {**event, "run_id": run_id})

        if workflow == "generate_subtasks":
            from api.planning import generate_subtasks

            with orchestrator.progress_scope(record_progress, run_id, session_id):
                result = await generate_subtasks({"uid": user_id})
        elif workflow == "generate_plan":
            from api.planning import generate_plan

            with orchestrator.progress_scope(record_progress, run_id, session_id):
                result = await generate_plan({"uid": user_id})
        elif workflow == "schedule_plan":
            from api.planning import schedule_draft_plan

            with orchestrator.progress_scope(record_progress, run_id, session_id):
                result = await schedule_draft_plan(
                    input_data["plan_id"],
                    {"uid": user_id},
                )
        elif workflow == "regenerate_plan":
            from api.planning import regenerate

            with orchestrator.progress_scope(record_progress, run_id, session_id):
                result = await regenerate(input_data["plan_id"], {"uid": user_id})
        elif workflow == "generate_mixed_schedule":
            from api.schedule import generate_mixed_schedule

            with orchestrator.progress_scope(record_progress, run_id, session_id):
                result = await generate_mixed_schedule({"uid": user_id})
        else:
            result = await orchestrator.execute_workflow(
                user_id=user_id,
                app_name="personal_assistant",
                session_id=session_id,
                input_data=input_data,
                workflow=workflow,
                run_id=run_id,
                progress_callback=record_progress,
            )
        run_success = getattr(result, "success", True)
        if run_success:
            await _persist_progress(user_id, run_id, {
                "run_id": run_id,
                "type": "workflow_completed",
                "workflow": workflow,
            })
        else:
            await _persist_progress(user_id, run_id, {
                "run_id": run_id,
                "type": "workflow_failed",
                "workflow": workflow,
                "error": result.error,
            })
        run_ref.update({
            "status": "completed" if run_success else "failed",
            "result": (
                result.output_data if hasattr(result, "output_data") else result
            ) if run_success else None,
            "error": None if run_success else result.error,
            "updated_at": datetime.now(timezone.utc).timestamp(),
        })
    except Exception as exc:
        logger.exception("Agent run '%s' failed for user '%s'", run_id, user_id)
        try:
            await _persist_progress(user_id, run_id, {
                "run_id": run_id,
                "type": "workflow_failed",
                "error": str(exc),
            })
        except Exception:
            logger.exception("Could not save failure progress for run '%s'", run_id)
        run_ref.update({
            "status": "failed",
            "error": str(exc),
            "updated_at": datetime.now(timezone.utc).timestamp(),
        })
    finally:
        async with _active_runs_lock:
            _active_run_counts[user_id] = max(0, _active_run_counts.get(user_id, 1) - 1)


@router.post("", status_code=status.HTTP_202_ACCEPTED)
async def start_run(
    request: RunCreateRequest,
    background_tasks: BackgroundTasks,
    user: dict = Depends(verify_token),
) -> Dict[str, str]:
    if request.workflow not in WORKFLOW_STEPS:
        api_workflows = {
            "generate_subtasks",
            "generate_plan",
            "schedule_plan",
            "regenerate_plan",
            "generate_mixed_schedule",
        }
        if request.workflow not in api_workflows:
            raise HTTPException(status_code=400, detail="Unsupported workflow.")
    if request.workflow in {"schedule_plan", "regenerate_plan"}:
        plan_id = request.input_data.get("plan_id")
        if (
            not isinstance(plan_id, str)
            or not plan_id
            or len(plan_id) > 128
            or "/" in plan_id
        ):
            raise HTTPException(
                status_code=422,
                detail="A valid plan_id is required for this workflow.",
            )
    if len(json.dumps(request.input_data, default=str)) > 100_000:
        raise HTTPException(status_code=413, detail="Run input is too large.")

    user_id = user["uid"]
    if request.idempotency_key:
        run_id = hashlib.sha256(
            f"{user_id}:{request.workflow}:{request.idempotency_key}".encode()
        ).hexdigest()
        existing_run = _run_ref(user_id, run_id).get()
        if existing_run.exists:
            data = existing_run.to_dict()
            return {"run_id": run_id, "status": data.get("status", "queued")}
    else:
        run_id = str(uuid4())

    async with _active_runs_lock:
        active_docs = (
            firebase_db.collection("users")
            .document(user_id)
            .collection("agent_runs")
            .where("status", "in", ["queued", "running"])
            .limit(MAX_ACTIVE_RUNS_PER_USER)
            .stream()
        )
        persisted_active = sum(1 for _ in active_docs)
        local_active = _active_run_counts.get(user_id, 0)
        if max(persisted_active, local_active) >= MAX_ACTIVE_RUNS_PER_USER:
            raise HTTPException(
                status_code=429,
                detail="Too many active workflows. Wait for a run to finish.",
            )
        _active_run_counts[user_id] = local_active + 1

    session_id = request.session_id or "personal_assistant"
    if session_id == run_id:
        async with _active_runs_lock:
            _active_run_counts[user_id] = max(0, _active_run_counts.get(user_id, 1) - 1)
        raise HTTPException(
            status_code=422,
            detail="session_id must be distinct from the generated run ID.",
        )
    now = datetime.now(timezone.utc).timestamp()
    try:
        _run_ref(user_id, run_id).create({
            "run_id": run_id,
            "user_id": user_id,
            "workflow": request.workflow,
            "session_id": session_id,
            "status": "queued",
            "created_at": now,
            "updated_at": now,
        })
        background_tasks.add_task(
            _execute_run,
            user_id,
            run_id,
            request.workflow,
            session_id,
            request.input_data,
        )
    except AlreadyExists:
        async with _active_runs_lock:
            _active_run_counts[user_id] = max(0, _active_run_counts.get(user_id, 1) - 1)
        existing_run = _run_ref(user_id, run_id).get()
        data = existing_run.to_dict() if existing_run.exists else {}
        return {"run_id": run_id, "status": data.get("status", "queued")}
    except Exception:
        async with _active_runs_lock:
            _active_run_counts[user_id] = max(0, _active_run_counts.get(user_id, 1) - 1)
        try:
            _run_ref(user_id, run_id).update({
                "status": "failed",
                "error": "Could not queue workflow execution.",
                "updated_at": datetime.now(timezone.utc).timestamp(),
            })
        except Exception:
            logger.exception("Could not mark unqueued run '%s' as failed", run_id)
        raise
    return {"run_id": run_id, "status": "queued"}


@router.get("/{run_id}")
async def get_run(
    run_id: str,
    user: dict = Depends(verify_token),
) -> Dict[str, Any]:
    doc = _run_ref(user["uid"], run_id).get()
    if not doc.exists:
        raise HTTPException(status_code=404, detail="Run not found.")
    return doc.to_dict()


@router.get("/{run_id}/events")
async def get_run_events(
    run_id: str,
    user: dict = Depends(verify_token),
) -> Dict[str, Any]:
    run_ref = _run_ref(user["uid"], run_id)
    if not run_ref.get().exists:
        raise HTTPException(status_code=404, detail="Run not found.")
    docs = (
        run_ref.collection("events")
        .order_by("created_at")
        .limit(100)
        .stream()
    )
    return {"events": [doc.to_dict() for doc in docs]}
