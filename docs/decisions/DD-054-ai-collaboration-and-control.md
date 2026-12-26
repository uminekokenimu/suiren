# DD-054: Suiren for Development with AI and for Controlling AI

**Status**: A1, A2, A4, A5, B2, and A3's `suiren check --json` built (DD-065, DD-069,
DD-082 to DD-090, DD-092, DD-093); A3's `suiren describe` was not. B2 and A4 were removed again (DD-135).
The rest decided by [DD-096](DD-096-what-suiren-covers-and-what-it-leaves.md): B4 is out
of scope, B5 is a section of the cookbook, and A6 stays open until there is a need for
it.

**Question**: How can swimlane diagrams written as text help people and AI develop
systems together, and how can they help control what AI agents do?

**What already helps**: the DSL is plain text, short, and diff-friendly (an AI reads and
writes it like code); lanes are roles, so "who decides" is visible; `suiren check`,
`locate()` and the editor's problems (DD-053) point to mistakes by line and column;
interactive diagrams describe every step for screen readers in English or Japanese
(DD-045), text that also lets a language model read a diagram without seeing it.

**Findings** (prototypes in the study, not in the library):

1. **Mistakes from other notations** (28 cases written as people or language models used
   to Mermaid, PlantUML, or a Japanese IME would write them): 10 stop with an error at the
   exact line and column; 2 are reported directly by the check (a name written two ways,
   a misspelled repeated name). 10 are caught only by a symptom: `->`, `→`, `=>`, `-.->`,
   `<->`, `- ->`, `-->|yes|`, `ーー＞`, `－－＞`, and `[Start]` silently become part of a
   step's name, and the check reports an empty lane or a step nothing leads to, not the
   arrow. 6 are silent: Mermaid shapes `{Ok?}` and `Check[...]`, decisions whose branches
   have no labels or only one branch, a loop with no way out, and `Receive#urgent` (by
   design). Error messages also miss easy hints: a full-width `：`, a lane's display name
   used as its alias, `lane C: Customer`, a `flowchart TD` header, a code fence left in a
   `.swim` file.
2. **Scenarios** (one choice at every decision; other branching runs in parallel; a loop
   taken at most once): the 32 samples have a median of 5 scenarios, at most 21, the
   1000-part machine 16; 6 or fewer scenarios cover every decision outcome in every
   sample. All 192 decision outcomes in the samples are labeled and no decision has a
   single branch, so requiring labels costs the samples nothing. Scenarios are a practical
   unit for tests, review checklists, and evaluation cases written by or for AI.
3. **Size** (the 32 samples as text): Mermaid flowcharts with a subgraph per lane are
   about as long as the DSL (median 1.1×); BPMN 2.0 XML is 7.7× longer as a semantic
   model and 18.5× with the diagram coordinates BPMN tools save (42× over all samples, 60×
   for the 1000-part machine). Against Mermaid the gain is not size but meaning: lanes as roles,
   decisions, the check, and links. (Mermaid has had a swimlane diagram of its own since 11.16.)
4. **Policy checks** (graph rules on a diagram): "every path to *Deploy* passes the
   release approval's *yes*" holds on `examples/ai/ai-assisted-development.swim`; adding
   one hotfix arrow breaks it, and the check returns the path that skips the approval.
   "Every high-risk operation passes a person's approval" holds on
   `examples/ai/agent-guardrails.swim`. Loops with no way out: none in the 32 samples, and
   the mistake case above is found.
5. **New samples** (`examples/ai/`): an AI-assisted change with human approvals, an AI
   agent whose risky operations wait for a person (Japanese), and research agents with a
   critic (screen mode). The third exposed connector tags drawn outside the drawing,
   fixed in DD-053.

**Options**:

A. Developing with AI (people and AI working on the same text):

| # | Option | What it gives | Cost |
|---|--------|---------------|------|
| A1 | **Mistake hints**: warnings for arrow-like text and Mermaid shapes inside names, unlabeled or single branches at decisions, loops with no way out; hints in error messages (full-width `：`, display name used as alias, `lane X: Name`, Mermaid header, code fence) | Turns the 16 indirect or silent cases into direct ones; helps people and AI equally | S |
| A2 | **A guide for language models** (`docs/llms.txt`): the grammar on one page, the rules, the common mistakes, and examples; a test parses every example in it | An AI writes valid diagrams from the start | S |
| A3 | **Machine-readable output**: `suiren check --json`, `suiren describe` (the steps, handoffs, and decisions as text or JSON, from the screen-reader text) | Agents in terminals and CI read results without parsing prose | S |
| A4 | **Scenarios**: `suiren scenarios` lists each scenario and a small set covering every decision outcome | Acceptance tests, review checklists, and AI evaluation cases from the diagram; coverage of scenarios | M |
| A5 | **Diagram diff**: `suiren diff old.swim new.swim` draws added steps and arrows bold and removed ones faded | Reviewing an AI's proposed process change as a picture | M |
| A6 | **MCP server** (`mcp/`, like `vscode/`, no dependencies): tools to render, check, describe, and list scenarios | Claude and other assistants draw and check diagrams directly | M |

B. Controlling AI (from soft to hard):

| # | Level | Option | Guarantee |
|---|-------|--------|-----------|
| B1 | Instruction | The diagram, or its steps as text (A3), in the agent's instructions; step IDs (`ALIAS:Name`) as the shared names of steps; the agent reports the step it is at | None: the model may deviate |
| B2 | Design time | **Policy checks** (finding 4): "every path to X passes Y", "every decision of the AI lane has a branch to a person", "every loop has a way out or a limit (timer or decision)" | The design has the human gates |
| B4 | During a run | **Enforcement**: the diagram becomes a state machine (`suiren/workflow`, environment-agnostic, no dependencies); an orchestrator offers the agent only the steps after the current one; person lanes are gates that wait; a tool gateway or a Claude Code `PreToolUse` hook asks it before a tool runs | The agent cannot skip a gate |
| B5 | Plan as a diagram | The agent proposes its plan as a swimlane; check and policy checks run on it; a person approves the picture; B4 holds the run to it | The approved plan is the one that runs |

Which tool a step may use, and which lane is a person or an agent, belong in a separate
binding keyed by step IDs, so the diagram stays a picture for people; the DSL would only
grow if the bindings prove the same everywhere.

**Recommendation**: in this order:
1. A1, A2, A3 (small; every user benefits, and AI-written diagrams become reliable).
2. B2 and A4 (design-time guarantees and scenarios; graph analysis on the parsed result,
   in a new core module).
3. B4 with one worked example (an agent with a
   tool gateway, as in `agent-guardrails.swim`); A6 when an assistant should use suiren
   directly. B5 follows from B2 and B4.

**Limits and risks**: decisions are free text, so a runtime cannot evaluate them: the
actor (a person or the agent) chooses a labeled branch and the runtime checks that it is
one of the branches. A diagram describes steps and roles, not data or permissions.
Enforcement must live in the orchestrator or gateway, never only in the prompt. An
agent's report of where it is can be wrong.
Diagrams drift from what systems do unless CI checks them. This is a lightweight,
text-first alternative to BPMN engines, not a replacement for them.

**Alternatives considered**:
- BPMN 2.0 and an execution engine → the standard for executable processes, but 8–19×
  more text, a heavy runtime, and hard for an AI or a reviewer to read in a diff
- Mermaid → as short, but no lanes as roles (it has a swimlane diagram since 11.16), no
  decision semantics or check
- Graphs in code (agent frameworks) → executable, but not a picture people review, and
  tied to one framework and language
- Instructions only (B1 alone) → nothing holds the agent to them
- Putting bindings (tools, permissions) into the DSL now → the diagram stops being a
  picture for people; wait until the needs are known

**Rationale**: The same short text is a picture for people, a specification an AI can
read and write, and a graph tools can check. Developing with AI needs that text to be
written correctly and reviewed easily (A1–A6); controlling AI needs the graph to carry
guarantees, at design time (B2), during a run (B4), and for plans an agent
makes itself (B5).
