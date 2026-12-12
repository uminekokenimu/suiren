# DD-031: Path Tracing on Focus

**Decision**: With `interactive: true`, pointing at a step highlights its own arrows (DD-027); focusing a step (Tab, click, or tap) traces its whole path: every step that leads to it and every step that follows from it, with the arrows between them, while everything else fades. Loop-back arrows are left out. Each node and arrow lists the steps whose path includes it in `data-path`, so the style needs one rule pair per step (`[data-path~="nK"]`). Escape (through `attachInteractions`) clears the trace.

**Alternatives considered**:
- One rule per step listing all its elements → Size grows with steps × elements; `data-path` keeps it near linear
- A separate mode switch → Hover for neighbors and focus for the path need no switch and also work on touch screens, where a tap focuses

**Rationale**: In large process maps the question is often "how do we get here, and what happens next?"; tracing answers it in one click without color (DD-026).
