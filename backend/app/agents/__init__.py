"""
Agents package root.

Importing agents.inbox triggers auto-registration of InboxIntelligenceAgent
and all its tools. Planning agent modules are imported here to register their runtime wrappers.
"""

import agents.inbox  # noqa: F401 — triggers IIA registration
import agents.planning  # noqa: F401 — registers planning agents

