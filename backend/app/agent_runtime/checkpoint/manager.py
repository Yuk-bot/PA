import asyncio
from typing import Dict, Any, Optional
import datetime
from pydantic import BaseModel, Field
from db.firebase import firebase_db

class Checkpoint(BaseModel):
    checkpoint_id: str
    session_id: str
    user_id: str
    step_name: str
    run_id: Optional[str] = None
    state_data: Dict[str, Any] = Field(default_factory=dict)
    working_memory: Dict[str, Any] = Field(default_factory=dict)
    session_memory: Dict[str, Any] = Field(default_factory=dict)
    output_data: Dict[str, Any] = Field(default_factory=dict)
    timestamp: float = Field(default_factory=lambda: datetime.datetime.utcnow().timestamp())

class CheckpointManager:
    """
    Checkpoint Manager enables state checkpoints to persist at each step
    of workflow execution, permitting pipeline recovery in case of system failures.
    Firestore collection: users/{uid}/sessions/{session_id}/checkpoints/{step_name}
    """
    def __init__(self) -> None:
        pass

    def _get_collection(self, user_id: str, session_id: str):
        return (
            firebase_db.collection("users")
            .document(user_id)
            .collection("sessions")
            .document(session_id)
            .collection("checkpoints")
        )

    async def save_checkpoint(
        self,
        user_id: str,
        session_id: str,
        step_name: str,
        state_data: Dict[str, Any],
        working_memory: Dict[str, Any],
        session_memory: Dict[str, Any],
        run_id: Optional[str] = None,
        output_data: Optional[Dict[str, Any]] = None,
    ) -> Checkpoint:
        cid = f"{run_id or session_id}_{step_name}"
        document_id = f"{run_id}_{step_name}" if run_id else step_name
        checkpoint = Checkpoint(
            checkpoint_id=cid,
            session_id=session_id,
            user_id=user_id,
            step_name=step_name,
            run_id=run_id,
            state_data=state_data,
            working_memory=working_memory,
            session_memory=session_memory,
            output_data=output_data or {},
        )
        
        doc_ref = self._get_collection(user_id, session_id).document(document_id)
        await asyncio.to_thread(doc_ref.set, checkpoint.model_dump())
        return checkpoint

    async def load_checkpoint(
        self,
        user_id: str,
        session_id: str,
        step_name: str,
        run_id: Optional[str] = None,
    ) -> Optional[Checkpoint]:
        checkpoint_id = f"{run_id}_{step_name}" if run_id else step_name
        doc_ref = self._get_collection(user_id, session_id).document(checkpoint_id)
        doc = await asyncio.to_thread(doc_ref.get)
        if doc.exists:
            return Checkpoint.model_validate(doc.to_dict())
        return None

    async def get_latest_checkpoint(
        self,
        user_id: str,
        session_id: str,
        run_id: Optional[str] = None,
    ) -> Optional[Checkpoint]:
        query = self._get_collection(user_id, session_id)
        if run_id:
            checkpoints = [
                Checkpoint.model_validate(doc.to_dict())
                for doc in await asyncio.to_thread(lambda: list(query.stream()))
            ]
            matching = [checkpoint for checkpoint in checkpoints if checkpoint.run_id == run_id]
            return max(matching, key=lambda checkpoint: checkpoint.timestamp, default=None)
        latest_query = query.order_by("timestamp", direction="DESCENDING").limit(1)
        docs = await asyncio.to_thread(lambda: list(latest_query.stream()))
        for doc in docs:
            return Checkpoint.model_validate(doc.to_dict())
        return None

    async def clear_checkpoints(
        self,
        user_id: str,
        session_id: str,
        run_id: Optional[str] = None,
    ) -> None:
        query = self._get_collection(user_id, session_id)
        docs = await asyncio.to_thread(lambda: list(query.stream()))
        for doc in docs:
            if run_id and doc.to_dict().get("run_id") != run_id:
                continue
            await asyncio.to_thread(doc.reference.delete)
