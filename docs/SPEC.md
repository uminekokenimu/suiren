# Project Specification

## Overview

A TypeScript library and command line that turn a text DSL into SVG swimlane diagrams.
It runs in Node.js and browsers and has no runtime dependencies.

## Why

- Mermaid draws swimlanes since 11.16 (each lane a subgraph of a flowchart), but in 13.0.0
  has no headings over lanes, steps across lanes, or phases, and nothing that reads the
  flow: scenarios, checks, differences. Nomnoml and Flowchart.js have no swimlanes;
  PlantUML has them but needs Java.
- Process diagrams belong next to the documents and code they describe: plain text in
  Git, reviewed in diffs, shown in Markdown.

## Policies

- **Zero runtime dependencies** (DD-001). Development tools are allowed when they clearly
  pay off (TypeScript, Playwright for checks, Node type definitions).
- **TypeScript, strict**; Node.js 22+ (every version that still gets fixes, DD-060); ES
  modules; ES2022 output with type declarations.
- **SVG as a string**; the core is environment-agnostic (no DOM, no file system). Only
  `src/cli.ts` touches files and only `src/interactive.ts` touches the DOM.
- **Japanese first-class**: widths, wrapping between phrases and words, and samples cover CJK text (DD-029, DD-034, DD-064).
- **Meaning without color** (DD-026): shapes, line styles, and fills carry meaning.
- **Excluded**: graph layout libraries (Dagre, ELK: no lane constraints), D3, parser
  generators (regular expressions suffice), jumps/GOTO (DD-003), config imports (DD-004),
  enforcement while a process runs (a diagram as a state machine, an orchestrator, hooks
  before a tool runs) and reading the logs of AI tools (DD-096).

## Scope

suiren covers what happens before a run: it draws a process, checks it, compares
versions, counts its ways, and checks rules on it. Watching or stopping a running agent
belongs to another tool, which may use suiren's parser and functions (DD-096).

| Area | What exists |
|------|-------------|
| DSL | Lanes, steps, decisions, start/end, fork/join bars, subprocesses, data stores, documents, labeled arrows, chains, loops, links, comments ([DSL.md](DSL.md)) |
| Layout | Vertical or horizontal lanes, lane-aware rows, same-row handoffs, line-side kits, packed sibling grids (stacked or side by side), wrapped labels, uniform mode, width fitting, lane order suggestion |
| Routing | Orthogonal A* routing with merges, bundles, crossing gaps, and label placement |
| Output | Accessible SVG; light, dark, and auto themes; links; CSS hover and path tracing; click events in the browser; scroll boxes with sticky lane names |
| Analysis | Likely mistakes with their fixes (`check`, also as JSON), the difference between two versions drawn as one picture (`diff`), scenarios and a set that takes every answer (`scenarios`), rules beside a diagram (`policy`) |
| Integration | Markdown code blocks (inline SVG or image sync), CLI with `--check`, PNG via headless Chromium, browser editor example |

Open work: [TODO.md](TODO.md).

## Risks

| Risk | Mitigation |
|------|------------|
| Layout quality on new kinds of processes | Realistic samples per domain, invariants, property and fan-in tests, visual check |
| Text width without a font engine | Per-character widths with a safety margin, checked in Chromium with several fonts (DD-029); own widths for Verdana-like fonts (DD-046) |
| Very large diagrams | Packing, kits, bundles, tree routing; the 1000-part machine in the heavy test tier (DD-033, DD-039, DD-040) |
| Platforms that shrink images (GitHub) | Wrapping and `maxWidth` (DD-034, DD-035) |
| Text that nobody has checked (a service that draws what visitors send) | Every line is read in time that grows with its length; `limits` on lanes, steps, arrows, and routing work, counted in steps so that it means the same on every machine; names escaped and link targets restricted (DD-059, DD-073) |
| Breaking DSL changes | Shapes and links reserved and documented before use; parser tests and fuzzing |
