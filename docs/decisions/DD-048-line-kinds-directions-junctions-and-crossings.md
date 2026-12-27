# DD-048: Line Kinds, Directions, Junctions, and Crossings

**Status**: Implemented, all 13 parts (all of them chosen, in the recommended
order). The earlier syntax keeps its meaning; see **Implementation** at the end.

**Findings** (a non-business sample: an IoT firmware rollout over operator, cloud API,
auth, storage, gateway, device, and sensor lanes; prototypes drawn by post-processing
the SVG):
- **One kind of line**: every arrow is a solid line with one head; only loop-backs
  (DD-014) are dashed. System, data-flow, and manufacturing diagrams need to tell
  material or main flow from information or signals, show request/response pairs, and
  draw associations without a direction.
- **Dashed already means "loop back"**: a data write to an earlier store (Telemetry →
  Image store) is drawn as a rework loop, which misleads outside business flows.
- **Merged lines hide where they join**: arrows into one node share their last stretch
  (DD-019) and fan-outs share a trunk (DD-033). Where a line joins another one there is
  no mark: Image store → Download image meets Issue token → Download image in a plain T
  that reads as a line from Issue token up into the store.
- **Crossing gaps** (DD-018) are always cut into the horizontal line. That is right for
  vertical lanes (the flow runs down, handoffs cross it), but in horizontal lanes (DD-043)
  it cuts the main flow. With dotted lines the 10 px gap disappears among the dots.
- **Mixed kinds would merge**: with line kinds, a dotted arrow could join a solid trunk
  and lose its kind, the way loops already must not merge with the main flow.

**Decision**:
1. **Line kinds in the arrow**: `-->` solid (as today), `..>` dotted (information,
   signals), `==>` thick (main or material flow), `---` a line without a head; labels
   inside as today (`..label..>`, `==label==>`, `--label---`). Only arrows of the same
   kind merge or share a trunk.
2. **Both directions**: `<-->`, `<..>`, `<==>` draw a head at each end (request and
   response, exchange); the layout treats them as pointing forward.
3. **Loops keep their kind**: a loop-back stays dashed only when written with `-->`; a
   loop written with another kind keeps that kind, and every loop still enters from the
   side or top as today.
4. **Junction dots**: a small dot (3.5 px) where one arrow's line joins or leaves another
   one's, never at a node. Dot = connection, gap = crossing, as in wiring diagrams. This
   changes every diagram that merges arrows, slightly.
5. **Crossings by importance**: the gap goes into the less important line: dotted before
   solid before thick; between equals, the line across the flow (horizontal in vertical
   lanes, vertical in horizontal lanes). A dashed or dotted line that keeps its line
   through a crossing is drawn solid for the gap's width, so the crossing stays visible.
6. **A legend line (optional)**: `legend ..> = Information` and similar lines draw a small
   key under the diagram, so kinds carry their meaning in standalone images.

**More findings** (second round: six samples beyond business processes, kept in
`examples/technical/` — an OAuth 2.0 PKCE login, an event-driven order system, a hospital
emergency department, a chemical batch plant, a CI/CD pipeline in horizontal lanes, and
the IoT rollout — and the line geometry of all 27 samples, measured):
- **Hidden arrowheads (a bug, fixed with this study)**: in horizontal lanes an arrow into
  a start or end pill stopped 15 px inside it, so its head vanished in the dark fill. The
  router took every pill as wide; in the flow space of horizontal lanes it stands upright.
  No check noticed it.
- **Labels beside their line**: 36 of 163 labels sit beside their line instead of on it,
  and 6 of those have another line just as close ("Pass" next to a merged trunk,
  "unclear" between two branches of one decision).
- **Opposite arrows side by side**: 10 places where arrows in opposite directions run
  less than 16 px apart for 40 px or more; protocols are worst (4 in the OAuth sample:
  each request and its reply).
- **Crowded arrowheads**: 7 places where two arrowheads end less than 16 px apart on one
  side of a step, typically a loop-back next to the forward arrow.
- **Dashed lines at crossings**: 43 crossings involve a dashed loop line; where the gap is
  cut into the solid line and the dash pattern also has a gap there, the crossing reads as
  two broken lines.
- **Unmarked joins**: about 50 places outside the packed manufacturing samples where one
  arrow's line joins or leaves another one's (thousands inside packed kits).
- **Side records take rows**: steps that write to a data store or document (lab system,
  PACS, certificate) get a store one row lower and two long parallel lines.
- **Fan-out to many lanes**: an event published to subscribers in three lanes leaves its
  step from three different sides instead of one trunk.

**More decisions**:
7. **Labels on their own line**: when the first straight run of a line is too short, the
   label sits on a later run of the same line (the line passes behind it) before it sits
   beside one; beside only as a last resort, and never where another line is as close.
8. **Room between opposite arrows**: arrows in opposite directions keep at least 16 px
   apart, or use different sides of a step (a request leaves on the right, its reply
   enters on the left).
9. **Room between arrowheads**: two arrows that do not merge end at least 16 px apart on
   a side; a loop-back takes another side when the forward arrow is there.
10. **Attached records**: a data store or document connected to a single step only by a
    line without a head (`---`) or a dotted one (`..>`) sits beside that step in the
    same row, with a short line, instead of taking a row of the flow.
11. **Broadcast trunks**: a step with arrows to three or more lanes sends them out on one
    side through one trunk, with junction dots where they leave it (publish/subscribe,
    notifications).
12. **Readability checks**: `npm run test:visual` measures the above (hidden or crowded
    arrowheads, labels off their line, opposite arrows side by side, dashed crossings,
    unmarked joins) and reports them as warnings with counts, so later changes show
    whether drawings get better or worse.
13. **Timers and messages**: `[@ Name @]` is a wait or a deadline (a box with round corners
    and a clock), `[> Name >]` a message sent or received (with an envelope), as BPMN's
    intermediate events; both may start a flow, a message may end one.

**Alternatives considered**:
- Colors per kind → the ink style must work without color (DD-026); kinds also read in
  print and for color-blind readers
- Arc line jumps → read as knots at normal size (DD-018); gaps plus junction dots are the
  wiring-diagram convention
- Arrowheads where a line joins a trunk instead of dots → crowd busy joins; a dot is
  smaller and also marks splits
- Never merging arrows → dense diagrams (kits, fan-in of 50 parts) would need a line per
  arrow (DD-019, DD-033)
- Reverse arrows (`<--` alone) → two ways to write the same arrow; write it the other way

**Rationale**: Outside business flows, the kind of a connection matters as much as its
direction, and dense drawings need the reader to tell joins from crossings at a glance.
Kinds in the arrow keep one connection per line in the source; dots and importance-based
gaps fix the two ambiguities found in the sample without color.

**Implementation** (measured over all 27 samples with `tools/readability.mjs`):
- `src/linemarks.ts` computes junction dots (paths that share a direction at a point but
  not all of them; none where arrows merge into one entry or within 16 px of a tip) and
  crossing gaps by importance; the renderer cuts gaps into any segment and draws a solid
  patch where a dashed or dotted line passes over a crossing.
- Labels try every spot on their own line before one beside it; a spot beside a line
  with another line as close is avoided when possible, without counting against the
  layout (that once re-ran whole layouts and made the heavy fan-in tier 8 times slower).
  Labels beside their line: 36 of 163 before, 8 after.
- Line kinds: `Edge` and `PositionedEdge` carry `line` and `heads` (absent for the
  defaults). The router merges and bundles only arrows of one kind; thick lines end 4 px
  before their tip, under a larger head; two-way and thick heads are defined only when
  used. Only a plain arrow that loops back is dashed.
- Attached records use the packing machinery: a two-column group of the step and its
  record. Broadcasts are fan-out bundles of arrows to three or more other lanes whose
  targets nothing else reaches (otherwise a merge into a target could share the trunk).
- When an arrow ends at a port, ports within 16 px on that side stay free for arrows that
  merge with it; when one leaves, they stay free for arrows leaving. Crowded arrowheads:
  8 to 0; opposite arrows side by side: 10 to 2.
- `test/readability.test.js` holds the totals to budgets (hidden heads 0, crowded heads 0,
  labels beside 8, opposite arrows 2, unmarked joins 0); the visual check reports them.

**Note, 2026-12-27**: a legend line is known by its arrow and its `=`. With nothing after
them that shows (nothing at all, or only characters that show nothing), it is a legend
line whose meaning is missing, and the message says so ("Expected the meaning of the arrow
after '='"). Such a line was passed on to the other kinds of line before: `legend --> =`
got a message about a node reference 'legend', and `legend ==> =` with a zero-width space
behind it declared a lane `legend` named `=> =`. Every other line reads as before: a
meaning may begin with `=` (`legend -->==` means "="), and a lane may be called `legend`
(`legend = Legal`).
