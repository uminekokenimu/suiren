# TODO

Open work only. When a task is done, delete it here.

## Next, in this order

| # | Task | Why | Size |
|---|------|-----|------|
| 1 | What is left of lines that cross twice or run close against each other (DD-074, DD-095, DD-097) | DD-095 mends a route where it wrongs an arrow routed before it; DD-097 makes steps aside straight where the track is free (seeds 1–300: 17 → 6). Left, with no cure that reached a third: 121 pairs that cross twice on seeds 1–300 (145 on 601–900), nearly all among arrows of merges and bundles, whose earlier arrow cannot move without its tree (longer second searches: 115–116 and 124–130); 262 close runs in opposite directions (330), the samples' 5 among them, on neighbouring tracks of one corridor right at a stub (a higher price beside the wronged arrow: 235–239 and 257–269, the samples still 5, pairs up to 144–154); on the 1000-part machine 18 crossings of one step's arrows inside kits whose tree a mend changed (no mends in large kits: 5, but pairs 2,689 → 13,246), and climbs and steps aside on the trunk of one bundle of hundreds of arrows, from the price of stub ends. Not tried: the order of the routing chosen with both arrows of a pair in view. The mend's cost (CPU medians, with and without it): the 1000-part machine 5,222 against 4,375 ms, the dense diagram 4,553 against 4,192, the screen diagram 1,953 against 1,843; on the dense and screen diagrams it is the counted steps of the second searches (+4.8% on dense), which cannot be won back with the same drawings. Two speed-ups with identical drawings missed the bar of a tenth and were not kept (a bounding-box filter in `headCrossings`; tree parts as two side-by-side lists: machine −2% CPU / −7% wall clock, dense −3% / −4%, screen 0 / −3%). The lever left, for the machine only: incremental tree parts of the big bundle (`sharedTrees` is quadratic there), which needs exact upkeep of the map order and the merge counts | M |
| 2 | Overview mode can be larger than document mode (DD-049, DD-038) | When measured, 6 of 32 samples are larger in area in `overview` than in `document`: manufacturing/drive-unit 5632×3206 → 5733×3510 (111.4%, wider and taller), manufacturing/assembly 2798×1150 → 3094×1150 (110.6%), order-to-cash 101.3%, ci-cd-pipeline 101.1%, agent-guardrails 100.9%, event-driven-order 100.2%; 21 of 32 are taller. Forced to horizontal lanes 11 are larger, procure-to-pay worst (128.3%, 2426×1038 → 2328×1388). The 1000-part machine is 15% smaller (11,506 against 13,503 ×10⁴ px²), the case the mode is tuned for; DD-049 promises no size relation. Cause 1, packing side by side (`packing.ts`, `ranks.ts`): each grid is made square and the groups of a lane tiled square, which widens the lanes that hold them (drive-unit MC, RI 868 → 1220, WH 1684 → 2032) while the longest chain of other lanes sets the height (29 → 28 rows): drive-unit +14.6%, assembly +10.6% alone; DD-038 foresaw it for small diagrams. Cause 2, `wrapWidth` 120 instead of 168 px: names wrap to more lines and a row (a lane, horizontal) grows to its tallest step: order-to-cash +1.3%, procure-to-pay horizontal +28% (lanes as thick as a wrapped diamond, 150 → 218 px). Tried and not kept: the smallest of four option mixes per diagram (cures all six, up to four layouts, worse to read: drive-unit head crossings 0 → 63, climbs 40 → 98); only the wrap width chosen per diagram (cures the four small ones and the large sample, not drive-unit or assembly, doubles the mode's layout time, worse for procure-to-pay and moving-in horizontal); side grids shaped like stacked ones (drive-unit still larger, 288 pairs that cross twice); side tiles fitted to the height the other lanes set, overview only: variant A (narrowest shape first) drive-unit 82.5% but head crossings 0 → 36 and climbs 40 → 84, assembly to document size with nothing worse, the large sample 14,742 → 10,330 px wide but head crossings 90 → 5,608; variant B (no step of another lane changes row) drive-unit 91.6% with climbs 40 → 44, assembly unchanged, the large sample −17% wide with opposite runs 331 → 475. Stacking the warehouse lane's three big grids bunches their combs so trunks cross at the arrowheads; narrowing the MC lane alone would pass (5285×3492, climbs 38), but no general rule picks that lane. Needs a decision: may overview lay out twice to pick its wrap width, may it trade readability for size, should side tiling stop at the height other lanes set (a change to DD-038) | M |
| 3 | The slant ports of every decision (DD-121, DD-057 items 4 and 6, DD-028) | A decision takes its slant ports at ±16 and ±32 only when it would otherwise share a port (DD-121). By DD-057's own rule every decision could have them, with stubs across the corner of its box; offered to all, they moved drawings that had no fault (two fingerprints, a count of DD-074), so that is a change to look at drawing by drawing, with the fingerprints and the samples made again | M |

## Only if needed

What is left of the AI options of DD-054 after the decision of 2026-11-26
([DD-096](decisions/DD-096-what-suiren-covers-and-what-it-leaves.md)): work to do only
when there is a need for it, not now. Enforcement while an agent runs is out of scope.
Below them, what the VS Code extension could do next, left out of DD-100, and what
the command line refuses today and could take.

| # | Task | Why | Size |
|---|------|-----|------|
| 4 | An MCP server (DD-054 A6) | An entrance to suiren's functions, like the VS Code extension, for assistants without a shell; those with one use `suiren check --json`, `suiren guide`, and the other commands | M |
| 5 | Policy rules in VS Code (DD-100) | A rules file beside the diagram (`flow.policy.json` beside `flow.swim`, as the AI samples have) or a setting that names it, its results as problems of the diagram; a decision of its own | M |
| 6 | Scenarios and changes for ```` ```swimlane ```` blocks in Markdown, in VS Code (DD-100) | **Show Scenarios** and **Show Changes Since the Last Commit** take a `.swim` file only | S–M |
| 7 | Changes against a chosen commit, and changes that follow the edits, in VS Code (DD-100) | The Git API's `show` takes any ref, so a quick pick of commits could come; the panel of changes is drawn again only when the command runs | S |
| 8 | An absolute `--dir` that works, for `suiren markdown` (DD-107, item 15) | Refused today as wrong usage. It could mean one folder for the images of all the documents, each document linked to it by a relative path; the clash check already sees two documents that write one file | S |

## Notes

- **Seed 20263013 of the fresh rich diagrams** (phases and records) has one step that
  sends nine loops back to the steps above it in one lane; the loops share stubs, since a
  step has fewer ports than that and loops are never bundled. DD-061 leaves this case
  ("beyond what a reader can follow") and DD-113 names it: not a task, but a run of
  `test/heavy/rich.test.js` with a `SUIREN_SEED_BASE` that reaches it fails.

- **GitHub shrinks wide images** to the page width; nothing in an SVG can prevent it.
  Documents meant for GitHub should use `--max-width` (DD-035). This is a limit of the
  platform, not a task.
