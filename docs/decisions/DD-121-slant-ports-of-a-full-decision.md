# DD-121: Slant Ports of a Decision With More Arrows Than Ports

**Status**: Current. A fresh seed of the heavy tier found it on 2026-12-10 (TODO 4); the
fault is old (earlier builds draw it too).

**Context**: `SUIREN_SEED_BASE=20265533 node --test test/heavy/rich.test.js` failed on
seed 20265555 (phases and records) under the default options, horizontal lanes, and
overview: `shared segment: Tést ünïcode 15->Wait 8 / Wait 8->台帳 20265555-1`. The
source reduces to ten lines (`test/routing.test.js`): the decision `Wait 8` has nine
arrows, of kinds that no rule lets share (one in solid, one in dotted, a two-way arrow,
four solid branches, which a decision bundles only above six, and two dotted ones out).

A trace of the router's ports showed why. Of the diamond's 16 ports, the 4 tips and
the 4 slant ports nearest the side tips (±10 px) reach the grid; the 8 slant ports at
±16 and ±32 px on its long sides never do. A port's stub runs to the first grid line
beyond it, and an unusable line (a point inside a step's clearance) is passed over only
within `NODE_CLEARANCE` + 0.5 px of the port (DD-057, finding 6). A slant port lies
inside the corner of the diamond's box: at 16 px it is 6.67 px inside the box edge, so
its own box's clearance reaches 10.67 px beyond it. A line at 5.67 px (another port's
line) was inside that clearance and not passed over, and the port was dropped. With
eight ports for nine arrows the ninth took the fallback of DD-061, "a node with more
edges than ports shares ports", and left by a port another arrow used: one by an arrow
in and one by an arrow out in the seed, two arrows out in the reduced source.

**Decision**: **Where the router would share a port of a decision because none of its
free ports reaches the grid, it first offers those free ports with stubs that pass over
the unusable lines in the whole clearance of the diamond's box**, not only near the
port (`usablePorts` in `router.ts`, `anchorPort(..., slant)` and `portReach` in
`routegrid.ts`). Such a reach is not kept in the cache of reaches (DD-091), which holds
the ordinary reach of each port. The costs of the search are unchanged: a slant port
costs what it cost before (DD-015, DD-028). A decision with as many ports that reach as
it has arrows is routed exactly as before, and so is every other step.

**Considered and not done**:
- Passing over those lines for every slant port of every decision (tried first): it
  offers new ports, among them the lower slants of DD-028 at a cost of 120, to every
  diamond, and moved drawings that had no fault (two fingerprints of `rich 3`, and the
  test of DD-074 that takes a step aside out only where that spoils nothing else). Right
  by DD-057's own rule, but a change of many drawings to be reviewed on its own.
- Growing a decision with many arrows, or bundling its branches below six: a layout
  rule that changes every hub (DD-061 declined it) or a change of the sharing rules
  (DD-033).

**Consequences**: The ninth arrow of such a decision gets a port of its own with a stub
across the corner of the diamond's box (a few pixels longer than a tip's). Only
drawings with such a decision change: no fingerprint of either tier and no sample moved.
A decision with more arrows than all of its ports still shares, as DD-061 says.

**Verification**: `test/routing.test.js`, "a decision with more arrows than ports that
reach the grid (DD-121)": the reduced source under three options is clean and uses nine
ports at `Wait 8` (the default and horizontal cases seen failing without the change;
overview draws this small source cleanly either way, the seed's own overview not), and
the same source with eight arrows keeps the eight ports it used before.
