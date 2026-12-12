# DD-033: Scale — Packed Siblings, Bundles, and a Faster Router

**Decision**:
- **Packing.** At least four equivalent sibling steps (same lane and shape, same predecessors and successors, connected only by unlabeled non-loop arrows) are packed into a near-square grid inside their lane instead of one row each. Arrows enter a packed step on the left above the middle and leave on the right below it, so every gap between columns (at least 72 px, room for two trunks) carries a tidy comb. Lanes that only send packed steps into a fork/join bar are left out of the bar's span, so a kit's bar sits right under its parts.
- **Parallel branches in one lane.** Two or more branches of one fork that land in the same lane (with the same successors) sit side by side in one row and keep their normal ports, so each drops straight from the bar and the bar stretches over them.
- **Bundles.** A step with more than three arrows out (decisions: more than six) bundles them: they may share their first stretch and exit, like a bus. A fork bar's branches into the same column share their drop. Arrows into a join bar merge when they come from the same packed group or the same column. Labels prefer stretches the arrow does not share, so they stay unambiguous.
- **Router speed.** Each search first runs in a window around its two nodes (plus 10 grid lines) and on the whole grid only when that finds nothing or only a route through other edges; search buffers are allocated once per routing pass and reused through a generation stamp.

**Alternatives considered**:
- Collapse equivalent steps into one "x 1000" node → Loses the individual parts a reader wants to see
- Bigger default spacing for large diagrams → Treats the symptom; the conflicts came from too many separate trunks, not too little room
- A different router (for example a channel router) → The A* router is fine once searches stay local and traffic is bundled

**Rationale**: A manufacturing process with 1000 parts, each its own step, took minutes and produced a diagram tens of thousands of pixels tall. Now a synthetic 1000-part assembly (10 kits) lays out in about 3 s without any invariant violation (the synthetic generator was later replaced by the realistic 1000-part machine, DD-040), and 40 random hubs with up to 40 arrows in and 20 out pass the invariants (`test/heavy/fanin.test.js`).
