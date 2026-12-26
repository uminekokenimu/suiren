# DD-090: The Difference Between Two Versions, as a Picture

**Status**: Current. Option A5 of DD-054 (2026-11-24): one
drawing of the new version with the removed parts in it, marks without color in every
theme, a legend, accessible text, a core module, the command with its summary and JSON,
and a sample pair.

**Problem**: When a person or a language model proposes a change to a process, the
reviewer has two texts. A text diff shows lines, not the drawing: a moved line looks
like a change, an arrow added to a list is hard to see, and what the new process looks
like is left to the reader's head. The reviewer wants one picture of the new version in
which what was added stands out and what was removed is still there, visibly gone.

**Decision**: a core module `diff.ts` (`diffDiagrams`, `diffText`, `renderDiff`,
`unitedDiagram`) and the command `suiren diff old.swim new.swim`.

1. **What is compared, by identity**: lanes by alias (a lane whose alias alone changed by
   its name: DD-104), steps by lane and name, arrows by
   their two steps, label, and kind (line and heads). A step that stays with another
   shape, note, link, or emphasis is **changed** (`aspects`: `shape`, `note`, `link`,
   `mark`, and `oldType` for a shape), and so is a lane with another name (`oldName`).
   A relabeled arrow, an arrow of another kind, and a **renamed step** are one removed
   and one added: renames are not guessed. In two texts with ids nothing needs guessing, and
   a renamed step is one change (DD-130). Comments, spacing, and the order of lines
   are no change. The title, the phases (and the phase a step is in, `step-phase`), the
   groups of lanes, the legend, and the first line (orientation, mode, numbered) are
   told in `other` and in the summary, and not drawn as changes. Each lane, step, and
   arrow has its `place`: `version` (`new` for added and changed, `old` for removed),
   `line`, `column`; for an arrow the place of its source's reference on the arrow's
   line, which `locate()` now gives (`SourceLocations.edges`). A parse error names its
   version (`details.version`).
2. **One drawing: the layout of the union.** `unitedDiagram` is the new version with the
   old version's removed lanes, steps, and arrows put back, each right after the part
   before it in the old version, and every part that differs with `change` (`Lane`,
   `Node`, `Edge`). A removed lane that would stand inside a group of lanes stands just
   after the group; a removed step keeps its old phase, which is kept for it when the new
   version dropped it. The union goes through the layout and the renderer like any
   parsed diagram, so every invariant of a layout holds for the whole, and the layout
   needs one rule only: a removed step has no number (`stepNumbers`), so the others keep
   those of the new version. `change` is carried to `PositionedLane`, `PositionedNode`,
   and `PositionedEdge` (placement and layout), which is all the renderer reads (DD-071).
   Without a difference the union **is** the new version's parse result, and its drawing
   is the new version's, byte for byte.
3. **The marks, line and text alone**:
   - A **badge** for each part that differs: a disc of 7 px in the ink of outlines with
     a sign cut out of it, **+** added, **−** removed, **~** changed. On a step at its
     upper left (the link's badge is at the upper right; on a decision up its upper left
     side, away from the text; on a bar at its first end); on a lane at the middle of the
     lower edge of the rule under its name (beside the name, with horizontal lanes); on
     an arrow on its line, at the middle or a third of a piece, the longest piece
     first, clear of steps, labels, and other arrows' lines where it can be, else in the
     middle of the longest piece (on a connector, on the stub out of its source), drawn
     over every line.
   - A **removed** part is plainly gone: a step hollow (also a start, an end, or a bar:
     the fill of a plain step, the ring of an end in the ink of outlines), with a dashed
     outline (`5 3`), no shadow, and its name and note struck through; an arrow at half
     its width (a dotted one keeps its width, whose dots would vanish), its label struck
     through; a lane's rule hollow and dashed, its name struck through. The class
     `suiren-removed` is on the shapes and the rule, `suiren-edge-removed` on the line.
   - A **changed** part is drawn as it is now; the summary says what changed.
   - A **legend** under the drawing names the marks that occur (after the kinds of
     arrows of a `legend` line), with the words of the locale ("added", 「追加」).
   - A step's **own emphasis** (`mark`, DD-080) keeps its meaning: weight of the outline
     and the name is the mark's, a badge is the difference's, and the two stand together
     on one step.
   - In the theme "auto" the badges, the hollow shapes, and the hollow rule have rules
     for the dark and for forced colors (`CanvasText` discs with `Canvas` signs).
4. **Accessible text**: the name says it is a difference ("Changes to Purchase
   approval", 「購買承認の変更点」); the description adds a sentence for each kind of
   change with the lanes and steps by name and the arrows counted; in an interactive
   drawing the description of a step begins with "Added.", "Removed.", or "Changed."
   (「追加。」), and a neighbor reached by an added or a removed arrow says so ("by an added
   arrow", 「（削除された矢印）」; DD-045).
5. **The command**: `suiren diff old.swim new.swim` writes the SVG to standard output (or
   `--out`), with the options of a render, and the summary on standard error: a count
   ("9 changes: 1 lane added, ..."; "No changes."; "No changes to lanes, steps, or
   arrows." when only what is not drawn changed), then each change after its place in
   its file (`old.swim:10:24: removed step P: Check the budget`, arrows as they are
   written, `M: Approve? --yes--> F: Second approval?`), then what is not drawn.
   `--locale ja` writes it in Japanese. `--json` prints the difference instead of the
   drawing: `old`, `new` (the inputs' names), `same`, `lanes`, `steps`, `arrows`,
   `other`. One input may be `-`. Exit 0 with or without differences, 1 for an input
   that cannot be read or does not parse (`file:line:column: message`, or
   `{ file, line, column, error }` with `--json`), 2 on wrong usage: not two inputs,
   `-` twice, `--check`, `--strict`, `--cover`, `--watch`, `--dir`, or `--out` with
   `--json`. No new flag.
6. **The sample**: `examples/diff/purchase-approval.old.swim` and `.new.swim`, drawn by
   `npm run examples` into `purchase-approval.svg` and the gallery; a purchase approval
   gets a second approver in a new lane (Finance), who checks the budget, so the step
   of Purchasing that did is removed; the request asks for a quote (a note). The golden
   tests, the readability budgets (the layout of the union: one climb more, the removed
   "yes"), and the visual check hold it; the scenarios' numbers of DD-088 leave the pair
   out.

**Alternatives considered**:
- **Two drawings side by side** → each version laid out alone puts the same step in
  different places, and the eye has to find the difference between two pictures; one
  layout of the union keeps the removed parts where they were and needs no matching.
- **Color** (green added, red removed) → the usual answer, but lost in print and in
  grayscale, unreadable for many color-blind readers, replaced under forced colors, and
  against the ink style (DD-026); a badge and a dashed, struck-through shape say the
  same in every medium.
- **Faded removed parts** (opacity) → a light gray is no longer "removed" in print and
  is overridden by nothing under forced colors, but it is also hard to read; struck text
  stays readable.
- **A thick outline for added parts** → that is the mark of DD-080, which a diagram may
  use for its own purpose; a diagram that marks a step would be misread.
- **A text diff** (lines added and removed) → that is what the reviewer already has;
  the summary on standard error gives it in the diagram's terms (steps, arrows), with
  places, for the cases a picture does not carry (the title, a phase).
- **Guessing renames** (a removed and an added step in one lane with the same arrows)
  → a guess that is wrong hides a real change, and a rename that is shown as removed
  plus added is still read right at a glance; left for later.
- **The removed parts kept out of the layout** (the new layout with ghosts at their old
  places) → the old places collide with the new steps; the union is laid out once and
  every invariant holds.

**Rationale**: One picture of the new version, in which removed parts still stand where
they stood, is what a reviewer reads fastest; laying out the union keeps every rule of
the layout without a special case, and marks of line and text keep the meaning in every
theme and medium, apart from the emphasis a diagram already has.

**What the tests hold**:
- `test/diff.test.js`: each kind of change with its places; every aspect of a changed
  step, a renamed lane, a relabeled arrow, an arrow of another kind, a renamed step;
  nothing between a diagram and itself, in comments, spacing, or the order of lines;
  everything between diagrams that share nothing; the same pairs in both directions
  mirrored (the samples, and 20 random diagrams of `richDiagram` with a damaged copy:
  arrows taken out, steps, arrows, and a lane put in); what is not drawn; a parse error
  of each version. The union: the order of its parts, a removed lane outside a group, a
  removed step's phase, the new version itself without a difference; every invariant of
  `test/invariants.js` on the united layout of the sample and of 48 random pairs, in
  both orientations (the invariant of numbers now leaves removed steps out); numbers.
  The drawing: byte for byte the new version's without a difference (samples and random
  diagrams, four sets of options, and changes that are not drawn); one badge per part
  and per kind in the legend, hollow struck-through removed steps, thin removed arrows,
  and none of it in a drawing of one version; the sample's parts one by one; a removed
  lane, start, end, and bar; a step's own mark beside a badge; the rules of the dark and
  of forced colors; the badges of arrows clear of steps and labels and apart on the
  samples, and off the lines of other arrows on 24 random pairs within a budget (5 have
  no free place). The
  accessible text in English and Japanese; the summary in both languages for every kind
  of change.
- `test/limits.test.js`: the color rules for everything drawn now see the drawings of
  differences (badges, hollow steps, rings, bars, data stores, and a lane's rule), and
  a rule of two classes (`.suiren-node.suiren-removed`) is read as such.
- `test/cli.test.js`: the SVG and the summary, the options of a render, Japanese, no
  difference, `--out`, `--json`, standard input in-process and as a program, errors of
  both versions in text and JSON, the usage errors, the help's line.
- `test/examples.test.js`, `test/readability.test.js`, `tools/visual-check.mjs`: the
  sample's drawing, its budgets, and its text fit, also in the dark.
- `test/boundaries.test.js`: `diff.ts` imports only the parser, the layout, the renderer,
  the types, and the type of a locale, and no module but the entry points imports it.
- `test/docs.test.js`, `test/llms.test.js`: the subcommands of the help.

**Verification**: 64 changes made on purpose to the built code, each run against the
tests it aims at; 60 seen failing, five of them only after a test was added (that only
arrows changed is a change; the file a drawing is named after; the badge of a
connector; the badges off other lines, held as a budget on random pairs; the error of
an unreadable input in JSON). To `diff.js` (19): the kind of an arrow, each aspect of a
changed step, a renamed lane, where a removed part is put back, groups, the phase of a
removed step, each topic of what is not drawn, the version of an error and of a place;
to the stages (5): the numbers, `change` on lanes, steps, and arrows, the places of
arrows in `locate()`; to the renderer (27): the dashes, the shadow, the fills, the
strokes through text, the thin line, each place and sign of a badge, the search of a
badge's place, the legend, the rules of the dark and forced colors, the rule of a
removed lane, the accessible name; to `accessibility.js` (3); to `cli.js` (8). Four
pointed at code that no test could tell from its absence, which was removed: the union
returned as the new version itself without a difference (the union is equal to it part
for part anyway), a shortest piece for a badge, keeping a badge apart from the badges
placed before it, and the steps' badges among those.
