# DD-041: Fast and Heavy Test Tiers

**Decision**: `npm test` runs the fast tier (`test/*.test.js`, about 10 s): every unit,
golden, boundary, and documentation test, 60 random diagrams, and 8 random hubs. The heavy
tier (`npm run test:heavy`, `test/heavy/`) runs the 1000-part machine, 400 random diagrams,
and 40 hubs in both packing modes; the large samples (`examples/large/`) are rendered only
by `npm run examples:large`. In CI the fast tier runs on every push and pull request (tests
once per Node version, coverage on Node 22), the visual check only on pull requests that
change something drawn, and the heavy tier on pull requests that change the layout or the
router, every Monday, and on demand.

**Rationale**: The tests grew with every merge (scale tests alone took 16 s, and the
realistic 1000-part machine takes minutes). Most changes cannot affect those results; the
ones that can (layout, router) still get them before merging, and the weekly run catches
anything else.

The rule for when the heavy tier runs on a pull request was widened to every file of
`src/` by [DD-099](DD-099-heavy-tier-runs-for-all-source-changes.md).

Which seeds of a sweep run in which tier, and how a case is shared between them, is in
[DD-110](DD-110-seeded-cases-split-between-the-tiers.md).

**Note, 2026-12-27**: the fast tier no longer takes about 10 s; it takes longer today, and [CONTRIBUTING.md](../../CONTRIBUTING.md) says how long.
