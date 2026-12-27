# DD-071: The Layout and the Router in Parts

**Status**: Current. Follows DD-058 (finding 7); the project's rule "1 file = 1
concern".

**Problem**: `layout.ts` had 2,085 lines: options, sizes, ranks, packing, positions,
tracks, retries, modes, width fitting, and orientation. `router.ts` had 1,629, and
its `routeEdges` was one function of 276 lines with about 100 branches. A change to
one stage meant reading the others, and every fix of DD-057 to DD-066 went into one
of the two files.

**Decision**: split both by what a part does, moving the code as it is.

| Module | Holds | Lines |
|--------|-------|-------|
| `metrics.ts` | `LayoutOptions`, the lengths derived from them, lines of text, sizes of steps | 467 |
| `packing.ts` | Grids of equivalent steps: finding the groups, their geometry | 293 |
| `ranks.ts` | Rows: loops, the longest path, handoffs on a row, fork/join bars | 513 |
| `placement.ts` | Lanes, rows, positions, bar spans, routing tracks | 467 |
| `layout.ts` | Runs the stages: one pass, retries, modes, width fitting, orientation | 430 |
| `routegrid.ts` | The router's types, ports, the sparse grid, occupancy | 491 |
| `routesearch.ts` | The search of one route, its costs, trees of arrows that run together | 573 |
| `router.ts` | The order of the arrows, shared ports and trunks, committing a route | 727 |

1. **Each module uses only those before it**: `metrics` → `packing` → `ranks` →
   `placement` → `layout`, and `routegrid` → `routesearch` → `router`. A constant
   lives where it is used first.
2. **What others import stays where it was**: `layout.ts` still exports `layout`,
   `layoutWithEffort`, and `LayoutOptions`; `router.ts` still exports `routeEdges` and
   the router's types.
3. **`routeEdges` is a loop over named steps**: `startRouting` (ports, grid, an empty
   record of who runs where), `routingOrder`, and per arrow `findRoute`, which asks
   `usablePorts` and `endAnchors` (where the arrow may start and end) and
   `sharedTrees` (which routed arrows it may run with) and searches near, wider, then
   everywhere. What the steps share is one object (`Routing`) instead of the
   variables of one function. Its longest function now has 58 lines.
4. **The drawings are the same, byte for byte, and so is the work**: every sample,
   the 1000-part one included, and 5,850 random layouts (the rich, plain, hub, deep,
   and big generators, each seed under the usual options and three random mixes)
   compared with the build before: the SVG, the passes, and the steps of the search.
5. **The order is a test** (`test/boundaries.test.js`): a module that imports a later
   one fails the suite, as does one of these modules growing beyond 800 lines.

**What is left as it is**: `assignRanks` (228 lines) and `findPackGroups` (149) are
one algorithm each, already told in inner functions with names; `searchRoute` (226)
is the loop that 95% of a slow layout runs in (DD-058), where a call per step costs
time. They can be read in one piece now that their files hold nothing else.

**Alternatives considered**:
- Splitting as tasks touch the parts (the plan of DD-058) → three tasks later the
  files were as long as before; one move, checked once, costs less than checking
  three
- Folders (`layout/…`, `router/…`) → the package and the tests name `dist/layout.js`
  and `dist/router.js`; a flat `src/` with one concern per file is the project's shape
- A class per stage → the stages are functions of their inputs (the project's style:
  no classes unless necessary)
- Rewriting the stages while moving them → then nobody could tell a slip from a
  change; moved code can be compared byte for byte

**Rationale**: The split follows the list of steps that `ARCHITECTURE.md` already
gave for the layout. Nothing was rewritten, so the proof is a comparison, not a
review: the same drawings and the same count of search steps before and after.

**Note, 2026-12-27**: the table no longer says where things are done: the types, `LayoutOptions` among them, stand in `src/forms.ts` ([DD-138](DD-138-the-parts-and-who-may-use-whom.md)); positions in `src/positions.ts` and the turn for horizontal lanes in `src/finishing.ts` ([DD-140](DD-140-the-placed-diagram.md)); the routing tracks are set by `src/asking.ts` ([DD-141](DD-141-the-request-to-the-routing.md)); retries, modes and width fitting are run by `src/integrating.ts`, and `layout.ts` is the entrance ([DD-143](DD-143-the-integrating-part.md)).
