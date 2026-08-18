import abc
from pydantic import BaseModel
from typing import Optional, List, Dict, Any
from agent_runtime.schemas.models import ExecutionContext, AgentResponse

class BaseRuntimeAgent(abc.ABC):
    #all agents inherit from this base-custom, user defined 

    def __init__(
        self,
        name: str,
        description: str,
        input_schema: Optional[type[BaseModel]] = None,
        output_schema: Optional[type[BaseModel]] = None,
        required_tools: Optional[List[str]] = None,
        tool_permissions: Optional[List[str]] = None,
        state_permissions: Optional[Dict[str, str]] = None,
        memory_permissions: Optional[Dict[str, str]] = None,
        retry_policy: Optional[Dict[str, Any]] = None
    ):
        self.name = name
        self.description = description
        self.input_schema = input_schema
        self.output_schema = output_schema
        self.required_tools = required_tools or []
        self.tool_permissions = tool_permissions or []
        self.state_permissions = state_permissions or {}
        self.memory_permissions = memory_permissions or {}
        self.retry_policy = retry_policy or {"max_retries": 3, "backoff": 1.5}

    @abc.abstractmethod
    async def run(self, context: ExecutionContext, input_data: Dict[str, Any]) -> AgentResponse:
       #main exection for agant called by execution engiene
        pass
