from types import SimpleNamespace
import pytest
from fastapi import BackgroundTasks, HTTPException
from pydantic import ValidationError

from agent_runtime.schemas.models import AgentResponse
import api.runs as runs_api


class _Snapshot:
    def __init__(self, data, doc_id=None):
        self.exists = data is not None
        self._data = data
        self.id = doc_id

    def to_dict(self):
        return self._data.copy() if self._data is not None else None


class _RunDocument:
    def __init__(self, store, user_id, run_id):
        self.store = store
        self.key = (user_id, run_id)

    def get(self, transaction=None):
        return _Snapshot(self.store.runs.get(self.key))

    def create(self, data):
        if self.key in self.store.runs:
            raise RuntimeError("Run already exists")
        self.store.runs[self.key] = data.copy()

    def update(self, data):
        self.store.runs[self.key].update(data)

    def collection(self, name):
        assert name == "events"
        return _EventCollection(self.store, self.key)


class _CounterDocument:
    def __init__(self, store, user_id):
        self.store = store
        self.user_id = user_id

    def get(self, transaction=None):
        return _Snapshot(self.store.counters.get(self.user_id))

    def set(self, data):
        self.store.counters[self.user_id] = data.copy()


class _EventDocument:
    def __init__(self, store, run_key, event_id):
        self.store = store
        self.key = (run_key, event_id)

    def set(self, data):
        self.store.events[self.key] = data.copy()


class _EventCollection:
    def __init__(self, store, run_key):
        self.store = store
        self.run_key = run_key

    def document(self, event_id):
        return _EventDocument(self.store, self.run_key, event_id)

    def order_by(self, field):
        assert field == "created_at"
        return self

    def limit(self, count):
        return self

    def stream(self):
        return [
            _Snapshot(data)
            for (run_key, _), data in self.store.events.items()
            if run_key == self.run_key
        ]


class _RunCollection:
    def document(self, run_id):
        return _RunDocument(self.store, self.user_id, run_id)

    def where(self, field, operator, values):
        self.filters.append((field, operator, values))
        return self

    def limit(self, count):
        self.max_results = count
        return self

    def stream(self, transaction=None):
        snapshots = [
            _Snapshot(data, run_id)
            for (user_id, run_id), data in self.store.runs.items()
            if user_id == self.user_id and all(
                (
                    data.get(field) in value
                    if operator == "in"
                    else data.get(field) == value
                    if operator == "=="
                    else data.get(field, 0) < value
                )
                for field, operator, value in self.filters
            )
        ]
        return snapshots[: self.max_results]

    def __init__(self, store, user_id):
        self.store = store
        self.user_id = user_id
        self.filters = []
        self.max_results = None


class _UserDocument:
    def __init__(self, store, user_id):
        self.store = store
        self.user_id = user_id

    def collection(self, name):
        if name == "agent_runs":
            return _RunCollection(self.store, self.user_id)
        if name == "agent_run_counters":
            return _CounterCollection(self.store, self.user_id)
        raise AssertionError(name)


class _CounterCollection:
    def __init__(self, store, user_id):
        self.store = store
        self.user_id = user_id

    def document(self, document_id):
        assert document_id == "active"
        return _CounterDocument(self.store, self.user_id)


class _UsersCollection:
    def __init__(self, store):
        self.store = store

    def document(self, user_id):
        return _UserDocument(self.store, user_id)

    def stream(self):
        user_ids = {user_id for user_id, _ in self.store.runs}
        return [SimpleNamespace(id=user_id) for user_id in user_ids]


class _FakeTransaction:
    def set(self, document, data):
        document.set(data)

    def create(self, document, data):
        document.create(data)

    def update(self, document, data):
        document.update(data)


class _Firestore:
    def __init__(self):
        self.runs = {}
        self.counters = {}
        self.events = {}

    def collection(self, name):
        assert name == "users"
        return _UsersCollection(self)

    def transaction(self):
        return _FakeTransaction()


def _use_fake_transactions(monkeypatch, store):
    monkeypatch.setattr(
        runs_api,
        "_execute_transaction",
        lambda operation: operation(store.transaction()),
    )


@pytest.mark.asyncio
async def test_start_run_is_idempotent_and_user_scoped(monkeypatch):
    store = _Firestore()
    monkeypatch.setattr(runs_api, "firebase_db", store)
    _use_fake_transactions(monkeypatch, store)
    tasks = BackgroundTasks()
    request = runs_api.RunCreateRequest(
        workflow="inbox_sync",
        idempotency_key="same-request",
    )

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
    assert store.counters["user-a"]["active_count"] == 1


@pytest.mark.parametrize(
    ("workflow", "input_data"),
    [
        ("schedule_plan", {"plan_id": "plan-1"}),
        ("generate_mixed_schedule", {}),
    ],
)
@pytest.mark.asyncio
async def test_scheduling_run_idempotency_is_preserved(
    monkeypatch,
    workflow,
    input_data,
):
    store = _Firestore()
    monkeypatch.setattr(runs_api, "firebase_db", store)
    _use_fake_transactions(monkeypatch, store)
    tasks = BackgroundTasks()
    request = runs_api.RunCreateRequest(
        workflow=workflow,
        input_data=input_data,
        idempotency_key="schedule-request",
    )

    first = await runs_api.start_run(request, tasks, {"uid": "user-a"})
    repeated = await runs_api.start_run(request, tasks, {"uid": "user-a"})

    assert repeated == first
    assert len(tasks.tasks) == 1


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
    _use_fake_transactions(monkeypatch, store)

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
    store = _Firestore()
    store.runs[("user-a", "run-1")] = {
        "run_id": "run-1",
        "status": "queued",
        "updated_at": 1,
    }
    store.counters["user-a"] = {"active_count": 1}
    monkeypatch.setattr(runs_api, "firebase_db", store)
    _use_fake_transactions(monkeypatch, store)
    events = []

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

    await runs_api._execute_run(
        "user-a",
        "run-1",
        "inbox_sync",
        "personal_assistant",
        {},
    )

    assert store.runs[("user-a", "run-1")]["status"] == "failed"
    assert events[-1]["type"] == "workflow_failed"
    assert all(event["type"] != "workflow_completed" for event in events)
    assert store.counters["user-a"]["active_count"] == 0


@pytest.mark.asyncio
async def test_start_run_honors_persisted_counter_without_process_local_state(monkeypatch):
    store = _Firestore()
    store.counters["user-a"] = {"active_count": 2}
    monkeypatch.setattr(runs_api, "firebase_db", store)
    _use_fake_transactions(monkeypatch, store)

    with pytest.raises(HTTPException) as exc_info:
        await runs_api.start_run(
            runs_api.RunCreateRequest(workflow="inbox_sync"),
            BackgroundTasks(),
            {"uid": "user-a"},
        )

    assert exc_info.value.status_code == 429
    assert not store.runs


@pytest.mark.asyncio
async def test_startup_marks_stale_running_runs_interrupted(monkeypatch):
    store = _Firestore()
    store.runs[("user-a", "stale-run")] = {
        "run_id": "stale-run",
        "status": "running",
        "updated_at": 100,
    }
    store.counters["user-a"] = {"active_count": 1}
    monkeypatch.setattr(runs_api, "firebase_db", store)
    _use_fake_transactions(monkeypatch, store)
    monkeypatch.setenv("AGENT_RUN_INTERRUPTED_TIMEOUT_SECONDS", "60")

    cleaned = await runs_api.cleanup_interrupted_runs()

    assert cleaned == 1
    assert store.runs[("user-a", "stale-run")]["status"] == "failed"
    assert store.runs[("user-a", "stale-run")]["error"] == "interrupted"
    assert store.counters["user-a"]["active_count"] == 0
