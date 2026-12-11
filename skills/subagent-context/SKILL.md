---
name: subagent-context
description: Use before creating or delegating work to any agent. Pass the complete relevant background and the reasoning behind decisions so the agent can challenge them after inspecting the real environment.
---

# Subagent Context

Before dispatching a subagent, give it the full relevant background—not only your conclusion. Include the goal, current facts, constraints, and why key decisions were made.

Treat those decisions as provisional. Once the subagent has direct knowledge of the environment, it should question or overturn them when evidence supports a better approach.

The purpose is independent judgment, not compliance. Hidden rationale makes the subagent execute the parent's assumptions; shared context lets it correct them.
