import pytest
from fastapi import BackgroundTasks, HTTPException
from pydantic import ValidationError

from agent_runtime.schemas.models import AgentResponse
import api.runs as runs_api


class _Snapshot:
    def __init__(self, data):
        self.exists = data is not None
        self._data = data

    def to_dict(self):
        return self._data.copy() if self._data is not None else None


class _RunDocument:
    def __init__(self, store, user_id, run_id):
        self.store = store
        self.key = (user_id, run_id)

    def get(self):
        return _Snapshot(self.store.runs.get(self.key))

    def create(self, data):
        if self.key in self.store.runs:
            raise RuntimeError("Run already exists")
        self.store.runs[self.key] = data.copy()

    def update(self, data):
        self.store.runs[self.key].update(data)


class _RunCollection:
    def __init__(self, store, user_id):
        self.store = store
        self.user_id = user_id
        self.statuses = []
        self.max_results = None

    def document(self, run_id):
        return _RunDocument(self.store, self.user_id, run_id)

    def where(self, field, operator, values):
        assert (field, operator) == ("status", "in")
        self.statuses = values
        return self

    def limit(self, count):
        self.max_results = count
        return self

    def stream(self):
        snapshots = [
            _Snapshot(data)
            for (user_id, _), data in self.store.runs.items()
            if user_id == self.user_id and data.get("status") in self.statuses
        ]
        return snapshots[: self.max_results]


class _UserDocument:
    def __init__(self, store, user_id):
        self.store = store
        self.user_id = user_id

    def collection(self, name):
        assert name == "agent_runs"
        return _RunCollection(self.store, self.user_id)


class _UsersCollection:
    def __init__(self, store):
        self.store = store

    def document(self, user_id):
        return _UserDocument(self.store, user_id)


class _Firestore:
    def __init__(self):
        self.runs = {}

    def collection(self, name):
        assert name == "users"
        return _UsersCollection(self)


@pytest.mark.asyncio
async def test_start_run_is_idempotent_and_user_scoped(monkeypatch):
    store = _Firestore()
    monkeypatch.setattr(runs_api, "firebase_db", store)
    runs_api._active_run_counts.clear()
    tasks = BackgroundTasks()
    request = runs_api.RunCreateRequest(
        workflow="inbox_sync",
        idempotency_key="same-request",
    )

    try:
        first = await runs_api.start_run(request, tasks, {"uid": "user-a"})
        repeated = await runs_api.start_run(request, tasks, {"uid": "user-a"})
        other_user = await runs_api.start_run(request, tasks, {"uid": "user-b"})

        assert repeated == first
        assert other_user["run_id"] != first["run_id"]
        assert len(tasks.tasks) == 2
        run_data = store.runs[("user-a", first["run_id"])]
        assert run_data["status"] == "queued"
        assert run_data["session_id"] == "personal_assistant"
        assert run_data["session_id"] != run_data["run_id"]
    finally:
        runs_api._active_run_counts.clear()


@pytest.mark.asyncio
async def test_run_status_cannot_be_read_by_another_user(monkeypatch):
    store = _Firestore()
    store.runs[("owner", "private-run")] = {
        "run_id": "private-run",
        "status": "completed",
    }
    monkeypatch.setattr(runs_api, "firebase_db", store)

    with pytest.raises(HTTPException) as exc_info:
        await runs_api.get_run("private-run", {"uid": "other-user"})

    assert exc_info.value.status_code == 404


@pytest.mark.asyncio
async def test_start_run_enforces_active_run_limit(monkeypatch):
    store = _Firestore()
    store.runs[("user-a", "run-1")] = {"status": "running"}
    store.runs[("user-a", "run-2")] = {"status": "queued"}
    monkeypatch.setattr(runs_api, "firebase_db", store)
    runs_api._active_run_counts.clear()

    with pytest.raises(HTTPException) as exc_info:
        await runs_api.start_run(
            runs_api.RunCreateRequest(workflow="inbox_sync"),
            BackgroundTasks(),
            {"uid": "user-a"},
        )

    assert exc_info.value.status_code == 429


def test_run_request_rejects_firestore_path_separators():
    with pytest.raises(ValidationError):
        runs_api.RunCreateRequest(
            workflow="inbox_sync",
            session_id="session/other",
        )


@pytest.mark.asyncio
async def test_plan_run_requires_safe_plan_id():
    with pytest.raises(HTTPException) as exc_info:
        await runs_api.start_run(
            runs_api.RunCreateRequest(
                workflow="schedule_plan",
                input_data={"plan_id": "plan/other"},
            ),
            BackgroundTasks(),
            {"uid": "user-a"},
        )

    assert exc_info.value.status_code == 422


@pytest.mark.asyncio
async def test_failed_agent_run_persists_failed_terminal_event(monkeypatch):
    run_data = {}
    events = []

    class _RunReference:
        def update(self, data):
            run_data.update(data)

    class _FailedOrchestrator:
        async def execute_workflow(self, **kwargs):
            await kwargs["progress_callback"]({
                "type": "agent_failed",
                "agent": "InboxIntelligenceAgent",
                "error": "Agent failed.",
            })
            return AgentResponse(
                success=False,
                output_data={},
                error="Agent failed.",
            )

    async def record_progress(user_id, run_id, event):
        events.append(event)

    monkeypatch.setattr(runs_api, "_run_ref", lambda user_id, run_id: _RunReference())
    monkeypatch.setattr(
        runs_api,
        "_persist_progress",
        record_progress,
    )
    monkeypatch.setattr(
        runs_api,
        "get_root_orchestrator",
        lambda: _FailedOrchestrator(),
    )
    runs_api._active_run_counts["user-a"] = 1

    await runs_api._execute_run(
        "user-a",
        "run-1",
        "inbox_sync",
        "personal_assistant",
        {},
    )

    assert run_data["status"] == "failed"
    assert events[-1]["type"] == "workflow_failed"
    assert all(event["type"] != "workflow_completed" for event in events)
    assert runs_api._active_run_counts["user-a"] == 0
