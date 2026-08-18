from typing import List, Dict, Any, Optional
from agent_runtime.schemas.models import ExecutionContext, ExecutionState

class AdkPlanner:
    """
    Expanded Planner that handles dynamic execution planning,
    delegation triggers, conditional branching, early stopping,
    and runtime adjustments rather than static sequential flow.
    """
    def __init__(self) -> None:
        pass

    async def plan_steps(self, context: ExecutionContext, state: ExecutionState) -> List[str]:
        
        #determines the sequence of agent names to invoke based on current execution context and state.
        
        
        
        workflow = state.state_data.get("current_workflow", "sequential")
        if workflow == "sequential":
            return ["InboxIntelligenceAgent", "ActAgent", "PriorityAgent", "EngagementPlanner"]
        return ["InboxIntelligenceAgent"]

    async def should_delegate(
        self,
        context: ExecutionContext,
        state: ExecutionState,
        current_agent: str,
        output_data: Dict[str, Any]
    ) -> Optional[str]:
      
        # Logic trigger: e.g. if inbox intelligence detects negotiation required, delegate to Negotiator.
        if current_agent == "InboxIntelligenceAgent" and output_data.get("needs_negotiation"):
            return "NegotiatorAgent"
        if current_agent == "ActAgent" and output_data.get("unresolved_risks"):
            return "RiskAgent"
        return None

    async def should_stop_early(
        self,
        context: ExecutionContext,
        state: ExecutionState,
        current_agent: str,
        output_data: Dict[str, Any]
    ) -> bool:

        # If any agent detects a fatal error or user cancellation, halt execution.
        if output_data.get("halt_execution") or state.state_data.get("halt_all_agents"):
            return True
        return False

    async def get_next_branch(
        self,
        context: ExecutionContext,
        state: ExecutionState,
        current_agent: str,
        output_data: Dict[str, Any]
    ) -> Optional[str]:
      
        # E.g. Branch to RescueAgent if conflict is unresolvable by engagement planner
        if current_agent == "EngagementPlanner" and output_data.get("conflict_detected"):
            return "RescueAgent"
        return None
