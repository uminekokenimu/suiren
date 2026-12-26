# DD-096: What Suiren Covers, and What It Leaves to Other Tools

**Status**: Current. Decided 2026-11-26 on the three parts of
[DD-054](DD-054-ai-collaboration-and-control.md) that were still open (A6, B4, B5):
they are not features of suiren, along the line below. Counting the ways of a diagram
and checking rules on it are no longer part of what suiren covers (DD-135).

**Question**: DD-054 listed ways in which suiren could help develop systems with AI and
control what AI agents do. A1, A2, A4, A5, B2, and the JSON of A3 are built (DD-065,
DD-069, DD-082 to DD-090, DD-092, DD-093). Are the rest, an MCP server (A6),
enforcement during a run (B4), and the plan as a diagram (B5), suiren's
work?

**Decision**: the line. suiren covers what happens **before a run**: it draws a process,
checks it, compares versions, counts its ways, and checks rules on it. Watching or
stopping a running agent belongs to another tool, which may use suiren's parser and
functions.

| Part | What it was | Decided |
|------|-------------|---------|
| B4 | Enforcement: the diagram as a state machine, an orchestrator that offers only the next steps, a hook asked before a tool runs | Not suiren's work. Out of scope ([SPEC.md](../SPEC.md)); it leaves the TODO |
| B5 | The plan as a diagram: an agent proposes its plan as a swimlane, a person approves it | A way of working, not a function, and what suiren has serves it today: the agent writes the plan with `suiren guide` (or `docs/llms.txt`), `suiren check` and `suiren policy` run on it, a person approves the picture. A section of the [cookbook](../COOKBOOK.md#a-plan-that-an-agent-draws-for-a-person-to-approve). Holding the run to the approved plan is not suiren's part |
| A6 | An MCP server with tools to render, check, and list scenarios | An entrance to suiren's functions, like the VS Code extension. Assistants with a shell are served by `suiren check --json`, `suiren guide`, and the other commands; the server would be for assistants without one. It stays in the TODO, to be done only when there is a need for it |

- **The cookbook section** uses the sample `examples/ai/ai-assisted-development.swim`
  and its rules beside it, since that diagram is the way of working itself (the plan
  drawn, checked, and approved before anything is implemented). Its block is the
  sample's text, and the commands it shows print what it shows; `test/docs.test.js`
  holds both, so neither drifts from the sample or the command line.
- **Nothing in `src/` changes.** The scope of `docs/SPEC.md` names the line, and
  enforcement at run time and the reading of logs stand among what is excluded.

**Alternatives considered**:
- Build B4 with one worked example, as DD-054 recommended → a runtime that holds an agent
  is a different product, with its own risks (an orchestrator that must never be
  bypassed); the parser and the functions are there for such a tool to use
- A new example made for the cookbook → the AI sample already shows the way of working
  and has its rules beside it
- Drop A6 entirely → it has a small part that is suiren's (an entrance without a shell),
  worth keeping where it can be found

**Rationale**: suiren is a tool for the design of a process: text that is a picture for
people and a graph that tools can check. What runs the process, and what holds an agent
to it while it runs, needs the diagram but not more of suiren; keeping that out keeps the
core small, environment-agnostic, and free of dependencies.
