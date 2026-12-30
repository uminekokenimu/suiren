# Architecture

How the code is organized and how a diagram is made. Exact numbers and types live in
the code (`src/types.ts`, constants at the top of each module); this document gives the
rules and points to the decisions behind them.

## Modules

| File | Role | Environment |
|------|------|-------------|
| `src/index.ts` | Public API: `render(source, options)`, re-exports, and the functions that check content and drawings of a caller before they hand them on (DD-152) | any |
| `src/parser.ts` | Step two of reading: the statements → lanes, nodes, edges (`ParseResult`) and their places (DD-139); errors and their hints in English or Japanese (DD-106); `parse` and `locate`, which run both steps | any |
| `src/parserwords.ts` | The messages of `parser.ts`, every error and hint, in English and Japanese (DD-106, DD-149) | any |
| `src/statements.ts` | Step one of reading: DSL text → the statements as written, as plain data (DD-139); the patterns of the notation and the functions that look at one line of text only | any |
| `src/layout.ts` | The entrance of the layout: checks options and limits, defaults of the modes, the order of the lanes → `LayoutResult` (DD-143) | any |
| `src/integrating.ts` | The integrating part (`integrate`, DD-143): runs the parts of the layout, again with more room (DD-113, DD-154), to fit a width, or for overview mode under two settings, and chooses the drawing | any |
| `src/numbers.ts` | The numbers of the steps of `swimlane numbered` (DD-079), for the layout | any |
| `src/metrics.ts` | The sizes derived from the options of the layout; lines of text and sizes of steps; the numbers that the drawing must agree on (DD-151) | any |
| `src/labelsizes.ts` | The size of an arrow's label, the two lines of a long one (DD-156), and the straight line it needs (DD-063, DD-146), for placement, labelling and the renderer | any |
| `src/options.ts` | The checks of option values for every public function: one `RangeError` per wrong value, naming the option, the value, and what is allowed; the bounds of the numeric options (DD-108) | any |
| `src/entrance.ts` | The check of data that a caller made or changed by hand: the content handed to the layout and the two lane suggestions, a drawing handed to the renderer, the scroll box and the line anchors. One `RangeError` that names the field and what is allowed; called once, in `index.ts` (DD-152) | any |
| `src/loops.ts` | The arrows that close a loop (DD-014) or lead back to an earlier phase (DD-075) | any |
| `src/ranks.ts` | The row of each step: the longest path, handoffs on a row, fork/join bars, phases one after the other (DD-075) | any |
| `src/flows.ts` | The separate flows of a diagram (no arrow between them), which of them stand woven into each other in a lane, and their turns (DD-133), for the ranks | any |
| `src/packing.ts` | Grids of equivalent steps (DD-033) | any |
| `src/placement.ts` | Content, settings, and hints → the placed diagram (`place`, DD-140); the planning behind it (size and row of every step) | any |
| `src/positions.ts` | Lanes and their groups (DD-076), rows, bands of the phases, positions of steps, bar spans | any |
| `src/asking.ts` | Placed diagram and content → the request to the routing (`ask`, DD-141): boxes, links, and the lines that arrows may run on | any |
| `src/finishing.ts` | Placed diagram, lines, and labels → `LayoutResult` (`finish`, DD-140): the size of the whole, turning for horizontal lanes, title, connectors, old names | any |
| `src/labelling.ts` | The entrance of labelling (DD-142): request, lines, and texts → the boxes of the labels (`label`), what they would report with one line each (`labelOnOneLine`, DD-156), and the lines evened with them (`even`) | any |
| `src/labels.ts` | Placement of edge labels on their routes, and what becomes of them when a line moves | any |
| `src/labelplaces.ts` | The places on and beside its line that a label could take, in the order of trying, made as far along the line as they are asked for (DD-165) | any |
| `src/routing.ts` | The entrance of the routing: a request → its lines (`route`, DD-141, DD-145); how many lines a request lacks (`linesMissing`, DD-154) | any |
| `src/router.ts` | Orthogonal routing of links between boxes: the order of the links, which share ports and trunks, where each may go (DD-071) | any |
| `src/routegrid.ts` | The router's sparse grid: ports of boxes, lines to run on, who occupies them | any |
| `src/routesearch.ts` | The search of one route (A*), its costs, and the trees of links that run together | any |
| `src/routequeue.ts` | The priority queue of that search | any |
| `src/routecommit.ts` | Recording a found route in the grid's occupancy: runs, shared trunks, taken ports | any |
| `src/routemend.ts` | The second search of a stretch of a route that crosses a link twice or runs close against one (DD-095) | any |
| `src/routeslide.ts` | Even lines about the lanes' boundaries: stretches of the finished lines slide to a better track of their gap (DD-136); called by `labelling.ts` | any |
| `src/laneorder.ts` | Optional lane order suggestion (DD-022); a group of lanes stays in one piece (DD-076) | any |
| `src/laneswap.ts` | The one swap of two neighbouring lanes that leaves the fewest crossings, by trial drawings (DD-132); above the layout, used by the check when asked | any |
| `src/renderer.ts` | `LayoutResult` → SVG string, themes, interaction style | any |
| `src/connectortags.ts` | Connector tags (DD-049): where they may go, what they keep clear of, and the place and link of each one | any |
| `src/linemarks.ts` | Junction dots, crossing gaps by importance, patches on dashed lines (DD-048), the number of crossings that a reader counts (DD-132) | any |
| `src/evaluation.ts` | The plain sums of a drawing (its size, and what the makers of lines and labels report), and which of two drawings of one diagram is better in an order of sums (DD-137); the full evaluation stands with the tests (DD-147) | any |
| `src/forms.ts` | The forms of the data that pass between the parts of the tool, and the options of the layout (DD-138); types only | any |
| `src/spacing.ts` | Distances between lines that parts share which do not use each other: the pitch of the lines that arrows may run on and their distance from a box, for placement and asking (DD-141); what is a close run, for routing and labelling (DD-142) | any |
| `src/check.ts` | Likely mistakes that still parse: names that look the same or are one name spelled two ways, lanes and phases without steps, syntax of other notations inside a name, lines of other notations read as something else (a lane named `> S: Order`, a label like a step, a step named like a lane), an arrow in a comment after content, loose ends, a decision's arrow without a label, a decision with one way out, a loop that no arrow leaves, one answer on two arrows of a decision, steps without an id in a text with ids and a number on its `ids` line that is behind (DD-130), and, only when asked, a swap of two lanes with fewer crossings (DD-132) (`suiren check`, DD-047, DD-065, DD-068, DD-075, DD-083, DD-084, DD-085, DD-109); the findings and the titles of their fixes in English or Japanese (DD-106). A list of rules, each a function of the facts (DD-144) | any |
| `src/checkwords.ts` | The words of `check.ts`, every finding and title of a fix, in English and Japanese (DD-106, DD-149) | any |
| `src/checkfacts.ts` | The facts of the check: what several of its rules ask, worked out once from what was read (DD-144) | any |
| `src/checknames.ts` | What one name holds: syntax of other notations, and the keys under which two names count as one (DD-065, DD-068, DD-083) | any |
| `src/ids.ts` | The forms of a text with ids of steps, there and back as edits of the references alone (`suiren ids`, DD-130) | any |
| `src/idwords.ts` | The messages of `ids.ts` in English and Japanese (DD-106, DD-149) | any |
| `src/diff.ts` | The difference between two versions of a diagram: lanes, steps, and arrows added, removed, or changed, with their places; what else changed; the united diagram (the new version with the removed parts where they stood) that the layout and the renderer draw with its marks; the summary in English or Japanese (`suiren diff`, DD-090) | any |
| `src/diffwords.ts` | The words of `diff.ts` in English and Japanese, and the types of what else changed (DD-106, DD-149) | any |
| `src/accessibility.ts` | Generated text: default title and summary, step names and descriptions, English or Japanese (DD-045) | any |
| `src/accessibilitywords.ts` | The words of `accessibility.ts` in English and Japanese (DD-106, DD-149) | any |
| `src/utils.ts` | Text width estimate (`getTextEm`, DD-067) | any |
| `src/helpers.ts` | Plain helpers for every part (DD-138): the lines of a text (`sourceLines`, DD-073), applying edits to a source (`applyEdits`, DD-070), XML escaping (DD-059), small sums of pixels and lanes | any |
| `src/glyphwidths.ts` | Advance widths of ASCII, Latin-1, Greek, and Cyrillic letters, read from fonts by `tools/glyph-widths.mjs` (DD-067) | any |
| `src/wrap.ts` | Line breaking of names: Latin between words, Japanese between phrases and words by character class (DD-034, DD-064, DD-119) | any |
| `src/scroll.ts` | Scroll box HTML with sticky lane names (`renderScrollable`, DD-037), and its rules for print in a `<style>` scoped to the box (DD-114) | any |
| `src/markdown.ts` | ```` ```swimlane ```` blocks in Markdown: inline SVG or image sync (DD-032); line anchors for editor previews (DD-055) | any |
| `src/markdownwords.ts` | The messages of `markdown.ts` in English and Japanese (DD-106, DD-149) | any |
| `src/anchors.ts` | Where steps are written and drawn, by row; the longest run in order; the line ↔ scroll position map (DD-055) | any |
| `src/markdown-it.ts` | markdown-it plugin (`suiren/markdown-it`, DD-050) | any |
| `src/remark.ts` | remark plugin (`suiren/remark`, DD-050) | any |
| `src/interactive.ts` | Click and keyboard events for diagrams in a page (`suiren/interactive`) | browser |
| `src/cli.ts` | The `suiren` command (the only module that reads and writes files) | Node.js |
| `src/cliwords.ts` | The words of `cli.ts` in English and Japanese (DD-106, DD-149) | any |
| `vscode/extension.cjs` | VS Code extension: the markdown-it plugin in the Markdown preview (DD-052); `.swim` preview, problems, outline (DD-053); completion, rename, quick fixes, saving as SVG and PNG (DD-070); hover on ids (DD-130); not in the npm package | VS Code |
| `vscode/swim.mjs` | The extension's parts that need no VS Code: preview page, problems, outline, places, links (DD-053); what completion offers, the edits of a rename and of quick fixes, the files to save, the queue of the render thread (DD-070); what an id stands for (DD-130) | any |
| `vscode/render-worker.cjs` | The thread that draws previews and files to save, one job at a time (DD-070) | Node.js worker |
| `vscode/syntaxes/` | TextMate grammars: `.swim` files and ```` ```swimlane ```` blocks in Markdown (DD-053) | VS Code |
| `tools/*.mjs` | PNG export, the visual check, and the reader of letter widths from fonts, with headless Chromium; `tools/pages.mjs` assembles the playground site and `tools/visual-pages.mjs` checks it in Chromium (DD-122), and its links also in Firefox and WebKit (DD-160); `tools/ai-guide.mjs` makes its guide for a chat from `docs/llms.txt` (DD-158), and `tools/sample-pair.mjs` its two versions to compare from `examples/diff/` (DD-159) (not published) | dev |
| `examples/browser-example.html` | The playground (DD-122): an editor beside the drawing, its script `browser-example.js`, its samples `browser-samples.js`, the text for an AI assistant and the diagram in its answer `browser-ai.js`, the generated guide for it `browser-guide.js` (DD-158), the findings of the check and the difference of two versions as the commands print them `browser-check.js`, the generated sample pair `browser-pair.js` (DD-159), and the link that holds a diagram `browser-share.js` (DD-160); served on GitHub Pages by `.github/workflows/pages.yml` | browser |

`test/boundaries.test.js` enforces the environment column, and that the modules import each
other in no circle, imports of types included.

What the tool tells a person is made from keys (DD-106): the place that finds something names a
key and hands values, and the sentence comes from the English or the Japanese table of that
module's words file (`parserwords.ts` beside `parser.ts`, and so on; DD-149). A words file holds
the tables, what only they use, and the function that gives the table of a language; it imports
nothing of the logic.

## Parts and who may use whom (DD-138)

The files belong to parts. A part takes and gives plain data, in forms that a person could
write by hand, and uses only the parts named here. Every part may use the forms and the plain helpers:

| Part | Does | May use, besides the forms and the plain helpers | Files |
|------|------|------|------|
| entrances and features | the command, the library's entry, Markdown and its plugins, the check, the difference | layout, reading, evaluation, drawing | `cli.ts`, `cliwords.ts`, `index.ts`, `interactive.ts`, `scroll.ts`, `markdown.ts`, `markdownwords.ts`, `markdown-it.ts`, `remark.ts`, `anchors.ts`, `check.ts`, `checkwords.ts`, `checkfacts.ts`, `checknames.ts`, `ids.ts`, `idwords.ts`, `diff.ts`, `diffwords.ts`, `laneswap.ts` |
| layout | content and options → finished diagram: checks the limits, fills in the mode, orders the lanes, and has it drawn | integrating part | `layout.ts`, `laneorder.ts` |
| integrating part | runs the parts, measures, compares, chooses; computes no place and no line itself | placement, asking, routing, labelling, finishing, evaluation | `integrating.ts` |
| reading | text → content of the diagram | nothing | `parser.ts`, `parserwords.ts`, `statements.ts` |
| placement | content and settings → where lanes, rows and steps stand | sizes, facts | `placement.ts`, `ranks.ts`, `packing.ts`, `positions.ts` |
| asking | placed diagram and content → what the routing is asked, in rectangles and points | facts | `asking.ts` |
| routing | rectangles and the arrows wanted between them → lines | nothing | `routing.ts`, `router.ts`, `routegrid.ts`, `routequeue.ts`, `routesearch.ts`, `routecommit.ts`, `routemend.ts` |
| labelling | lines and texts → places of the labels; lines evened together with their labels | sizes | `labelling.ts`, `labels.ts`, `labelplaces.ts`, `routeslide.ts` |
| finishing | placed diagram, lines and labels → finished diagram | sizes, facts | `finishing.ts` |
| evaluation | drawing → its plain sums; which of two is better in an order of sums | nothing | `evaluation.ts` |
| drawing | finished diagram → SVG | sizes | `renderer.ts`, `connectortags.ts`, `linemarks.ts`, `accessibility.ts`, `accessibilitywords.ts` |
| sizes | how wide a text is, how names wrap, how large steps and labels are | nothing | `metrics.ts`, `labelsizes.ts`, `utils.ts`, `glyphwidths.ts`, `wrap.ts` |
| facts | what follows from the content alone: separate flows, arrows that close loops, numbers of steps | nothing | `flows.ts`, `loops.ts`, `numbers.ts` |
| plain helpers | the lines of a text and edits to it, escaping, small sums of pixels and lanes | nothing | `helpers.ts` |
| forms | the forms of the data, and the checks of settings and of data from outside | nothing | `types.ts`, `forms.ts`, `options.ts`, `entrance.ts`, `spacing.ts` |

`test/parts.json` holds the same table as data, and `test/parts.test.js` compares the two and
every import between the files with it. No import goes against the table. An
exception would be listed in `test/parts.json` with what has to move for it to go; an import against
the table that is not listed fails the test, and so does an entry whose import is gone.

## Data flow

```
DSL text ─ parse ─▶ ParseResult ─ layout (+ router) ─▶ LayoutResult ─ render ─▶ SVG
                                                                     └ markdown / cli wrap it
```

## Parser (`parser.ts` with `statements.ts`, DSL in [DSL.md](DSL.md))

Reading takes two steps with plain data between them, the statements as written (DD-139;
the forms are at the head of `statements.ts`):

1. `statementsOf` in `statements.ts`: the text in, the statements out. It asks nothing about
   lanes or ids. Of the lines around it a line needs only the shape of the text: whether it
   is the first statement (`statementsOf`), stands below an arrow at a line's end (`flowAt`,
   `goOn`), or inside a list (`listAt`). `LINE_KINDS` holds the order in which the kinds are
   tried. What is no statement becomes one of the kind `fault`, and reading goes on.
2. `contentOf` in `parser.ts`: the statements in, the content, the places, and the errors out.
   `settle` walks down once and says what each reference means, given the lanes and the
   `ids` line above it; `holds` is the one rule that chooses between the two readings a
   reference may have. `resolveIds` finds what each id stands for. `tie` puts the references to one
   step together, and what is said of it: shape, phase, links, notes, arrows.

A fault is a key with what fills its message until `inWords` puts it into the language asked
for, from the tables of `parserwords.ts`; hints for other notations (`syntaxHint`) are keys too. What stands above the first
fault is tied before that fault is told, so an earlier conflict comes first; in a text with
an `ids` line the fault is told at once. `readSource` runs both steps for `parse`, `locate`,
the check, and the forms of ids, and hands out the statements too (`written`). The check has its arrows
(`arrowsByLine`) and the places of the comments, the labels, and the names of phases from them; it looks at
the raw lines for what a message quotes or a fix copies, and for whether the rest of a line is empty.

Line by line (a line ends with a line feed, a carriage return, or both: `sourceLines`
in `helpers.ts`, which the check, `applyEdits()`, and the Markdown functions share, so a
line number means the same everywhere, DD-073): control characters and the separators
U+2028 and U+2029 are read as spaces (DD-059); comments are stripped; arrows, list braces, `＃`, `＝`, and the colon
after a lane's alias typed in full width are read as their half-width forms, one
character for one (DD-065); `legend` lines, a `title Text` line (DD-081; the text as
typed, one per diagram, `ParseResult.title` and `SourceLocations.title`), `phase Name` lines (DD-075), `group ALIAS,
ALIAS = Name` lines (DD-076), `note ALIAS: Name = Text` and `mark ALIAS: Name` lines
(DD-078, DD-080; the reference is read as a link line's, and a note's text begins at
the first equals sign between spaces, else at the first one: `noteParts`), `link ALIAS:
Name = target` lines (DD-024), then
`ALIAS = Name` lanes, then lines with arrows (split at every `-->` or `--label-->`), then
standalone `ALIAS: Name` nodes; anything else is a `ParseError` with line and column.
A line with arrows that ends in one goes on with the next line past comment lines, also
into a list or out of one (`goOn`, DD-128); `readSource` gives the check the
places of those arrows with the result and the locations.
A node takes the phase of the last `phase` line above its first mention, or of the one
above a line on which it stands alone. The lanes of a `group` line are defined above it,
each in one group, and stand next to each other (`ParseResult.groups`, in the order of
the lanes); the line does not move a lane. A note line adds a paragraph to the step's
`notes` (the same text once), a mark line sets `marked`; a fork/join bar with either is
an error at the first such line, found after all lines are read, wherever the bar's
shape is written. The word `numbered` on the first line sets `ParseResult.numbered`
(DD-079).
Nodes are identified by lane and name; shape markers apply wherever they are written
(DD-020); identical edges are kept once (DD-011). A node without `ALIAS:` takes the lane of the node
before it, and a list (`NODE --> {` … `} --> NODE`) is collected until `}` and then
expanded member by member as if each were its own line, so the long and short forms give
identical results (DD-047). The first line may name the orientation and the mode
(`swimlane horizontal screen`; DD-043, DD-049). `locate()` runs the same parse and also
returns where each lane is defined and each node first mentioned (DD-053); `parse()`
leaves positions out, so its results stay comparable.

The patterns define the language, and a line is still read in time that grows with its
length (DD-073): a pattern is not tried where it cannot match. `arrowMatches` blanks
every `--`, `..`, or `==` behind the last arrow end of its kind before it searches, the
full-width patterns are applied only up to their last closing, and link lines and lines
that look like a lane are read by hand (`linkParts`, `laneLike`). `test/limits.test.js`
holds each of these to its pattern on random lines.

`test/reading.test.js` holds what is read and refused in tables: every error with its
place and its details, the lines that two kinds of statement could take, and which of
two faults in one source is told. `test/statements.test.js` holds the statements between the
two steps.

A step across lanes (`S+L: Name`, DD-124) is read as one only when every part
is a defined alias; its node keeps the home lane in `lane` and gets `lanes`. A second
walk ties the settled statements again with a map from each covered lane and name to the step: every
reference writes all its lanes (in any order), and one that names a covered lane alone,
or another set, is an error (`spanLanes`). The allowed shapes are checked there too; the
lanes need not stand next to each other (DD-124).

In a text with an `ids` line (DD-130) `@5` may stand above the place that names it. Between
settling and tying, `resolveIds` finds the first place of each id that has the name (a lane
taken over from an id is noted as that id, and followed). `readSource` also
gives every reference with its end and its id (`refs`), for what edits the references.

## Layout (`layout.ts` and its stages)

`layout.ts` is the entrance: it checks the options, does step 0, and hands over to the integrating
part (`integrating.ts`, DD-143), which runs the steps below and decides how often. The steps themselves live in
`metrics.ts` (4), `loops.ts` (1), `packing.ts` (2), `flows.ts` and `ranks.ts` (3), `positions.ts` (5),
`placement.ts` (puts 1 to 5 together), `asking.ts` and `routing.ts` with `router.ts` (6),
`labelling.ts` with `labels.ts` (7), and `finishing.ts` (9, 10). Of the modules up to `placement.ts` each uses only the ones before it in
that list (DD-071).

Inside placement the sizes and the plan of the rows are two things (DD-148). `Metrics` holds what follows from the
options and the texts. `stepShapes` measures every step once, and `stepSizes` gives the map of finished sizes that is
handed on. The rows have a type for each state: `RowPlan` (by the steps in them), `RoomyRowPlan` (`withLabelRoom`:
with room for labels), and `PlacedRows` (`placeRows`: with their tops), which `rowTop`, `positionPhases`, and
`positionNodes` take. Lanes touch: each begins where the one before it ends (`positionLanes`), and `laneStretch` gives
the start and the width of neighbouring ones.

The rows come from `assignRanksAroundBars(input)` in `ranks.ts`. `RankingInput` holds all that does not change while
they are given out, and `Ranking` what comes out: the row of each step, and the place of each packed group on its
rows (DD-038). Which cells of a lane and a row are taken is kept in a grid of its own (`RankGrid`: `firstFreeRow`,
`takeRow`, `takeBlock`).

The forms of `forms.ts` stand between the steps as plain data (DD-140, DD-141, DD-142). `place(content, settings,
hints)` gives the **placed diagram** (`Placed`): lanes, groups, phases, rows, steps, blocks, and
the size of the ground, with nothing about arrows. `finish(placed, drawn, content)` makes the
finished diagram from it and the lines and labels; with `null` for them it gives the boxes
alone. A round that is to differ says so in **hints**: `room` (16 px more beside the steps of
every lane and 24 px between rows, so many times), `narrow` (names wrapped at a share of the
usual width, lanes at their least padding), or `oneLine` (the room of one line for every label,
also a long one, DD-156). The planning (rows, sizes, grids) stays inside
`placement.ts`. `place` alone plans afresh each time and remembers nothing; the run that draws one
diagram makes a place to keep the plans (`keepPlans`) and hands it to every call as a fourth argument,
unread, so a round with more room plans nothing again (DD-150). Room in one direction alone is asked for in the
settings (`roomier`, DD-154).

Between placing and routing stands the **request** (`Request`, DD-141). `ask(placed, content)`
makes it: the steps as boxes with an outline, the arrows as links, and the lines that
arrows may run on, called tracks below: about every boundary of two lanes, between the columns
of a block, and between the rows. It names no lane and no type of a step. `route(request)` gives
the lines, the conflicts, and the work: it hands the request as it is to the router, which reads
nothing but its fields (DD-145). The tests check what is asked, for every example and for requests written
by hand (`checkRequest` in `test/requestcheck.js`), and find lines for those that name none (`findLines` in
`test/routelines.js`, DD-147).

After it stands labelling (DD-142). `label(request, lines, content, placed, settings)` gives a box for each
label and the penalty of the places it had to take (`Labels`); `even(request, lines, labels, content,
placed, settings)` gives the lines and the boxes as drawn (`Drawn`), and runs once, for the drawing that is chosen.

0. **Mode** (DD-049): the mode (option, then file, then `document`) fills in defaults
   under the explicit options. `screen`: `staircase`, `evenRows` (every row as tall as
   the tallest), `rowHeight: 70`, and with vertical lanes `maxWidth: 1240`; `overview`:
   `packedGroups: "side"`, `wrapWidth: 120`. In `overview` steps 1 to 5 also run with the
   options of `document`, and the smaller of the two is drawn (`smallerOfTwo`, DD-126):
   the one smaller as placed is routed (`leastArea`), the other only if it could still be
   smaller; two placed diagrams that are the same data are one drawing.
   After the steps below, `screen` marks arrows whose ends are more than a screen apart
   (1180 px across, 640 px along the flow) as connectors.
1. **Loops**: a DFS finds the edges that close loops (DD-014); ranking ignores them.
   An arrow from a step of a later phase to a step of an earlier one closes a loop by
   definition and is taken out before the search (DD-075).
2. **Packing**: groups of four or more equivalent siblings (same lane, shape,
   predecessors, successors; unlabeled arrows, of one kind in and one kind out, DD-061)
   become grids inside their lane (DD-033);
   two or more branches of one fork into one lane share a row. Steps into a kit (a join
   with four or more arrows in) are packed from two up, and the kit does not stretch over
   their lanes (DD-040). Groups of a lane that become ready together are made wider when
   they stack, so the lane's block is about square, and share one column width (DD-040);
   with `packedGroups: "side"` they are tiled side by side instead (DD-038).
3. **Ranks** (rows): breadth-first from the entry nodes. A step goes one row below its
   predecessor; a handoff to another lane stays on the row when the row keeps one
   direction and nothing is in between (DD-017, DD-023). A taken lane cell pushes the
   step down (DD-009). Packed groups take a block of rows. Fork/join bars move down until
   their whole span is free (DD-030). With phases the steps get their rows stage by
   stage (`phaseStages`: the steps without a phase, then each phase in order): a step of
   a later stage that is ready waits, and when nothing of the earlier stages is left,
   the next stage starts one row below everything that has a row (DD-075).
   Flows that share no arrow (`flowNumbers`, `flows.ts`) are ranked together at first.
   Where the rows of two overlap in a lane, within one phase, they would be drawn woven
   into each other: the one that begins lower in this first ranking (on the same row, the
   later one in the text) then follows the other (`followWoven`), its steps wait for their
   turn (`flowTurns`, finer than the stages) and start below the last row of the other
   flow, and the ranking is repeated until no two are woven (DD-133). The order stays as
   the first ranking gave it (`flowParts`). Flows that share no lane, or are not woven, stay beside each other, and a
   diagram of one flow is ranked once.
4. **Sizes**: text widths are estimated per character (DD-029): letter by letter for
   Latin, Greek, and Cyrillic, an em for CJK (also in bold, DD-118), nothing for marks that sit on another
   character, more than an em for an emoji (DD-067), with own widths for wide fonts
   such as Verdana (DD-046); labels wrap into balanced lines without cutting
   words, Japanese ones included (`wrap.ts`; DD-034, DD-064, DD-119), and the words are
   measured once for all the widths that balancing tries (DD-165); decisions
   are sized so their text fits; `uniform` equalizes sizes (DD-035). Rows with taller
   nodes grow individually.
5. **Positions**: lanes side by side, nodes on their lane's line (packed nodes in
   columns around it); bars stretch over their branches' lanes (DD-020, DD-023), towards the
   middle of a step across lanes, but never over a step on their own row (a bar held back so
   is widened over its own lane where there is room). A data
   store or document that one step alone writes to stands beside that step on its row
   (DD-048): on the right, or on the left when the step hands over to its right. The
   step stays on the line, so a lane is as wide as its content reaches on both sides of
   its line (`laneExtents`), and the line of a lane with records is not in its middle
   (DD-074). Where a labeled arrow runs
   straight between two steps with nothing between them, the gap below the upper one, or
   the two lanes, grow as far as the label needs with 20 px of its line in
   sight and 10 px for each arrowhead (DD-063, DD-146). A step with a record beside it
   is such a step too, but for an arrow that leaves it on the side of its record: that
   one goes around the record. A label wider than 10 em of its font has two lines where
   its line runs as its text does, and placement, labelling and the renderer read that
   from `labelsizes.ts` (DD-156); the labelling tries the places of both ways to write it
   in one order along the arrow, two lines before one at each place, so a label keeps one
   line where only that has a clear place near the start. Below the last row of a phase
   there are 24 px more (`PHASE_GAP`), with the line between the two bands in their
   middle, and the routing tracks of that corridor keep a track's distance from the line
   (`linesAcross` in `asking.ts`). A band is at least as long as its title needs, and the titles
   stand in a band of their own beyond the first lane (`phaseHeaderSize`: `offsetX`, or
   `offsetY` with horizontal lanes, reaches that far; DD-075). The names of the groups
   of lanes have the first part of the header band (`withLaneGroups`:
   `laneGroupHeaderSize`, a part of `headerHeight`): a strip above the names of the
   lanes, or a column at the left of them with horizontal lanes. A name wraps as wide
   as the names of its lanes together (as the name of one lane beside horizontal
   lanes), and the lanes of a group are together as wide (or as high) as its name
   needs (DD-076).
   A step's size (`shapeSize` in `metrics.ts`) holds its text block: the lines of its
   name, measured bold when the step is marked (DD-080), the first with the number of
   a numbered step before it (`Metrics.numbers` from `stepNumbers`, in the order of the
   parsed nodes; the name wraps in the width left beside the number; DD-079), and below
   a hairline the lines of each paragraph of its note in the size of arrow labels,
   wrapped about as wide in px as names (`noteLines`, `noteHeight`; DD-078). The block
   is as tall as the name's lines plus the note, and every shape grows by that height;
   a pill also keeps the corners of a tall block inside its round ends. The line cache
   key holds the kind, the wrap width, the weight, and the number.
6. **Routing** (below). If routes conflict or labels cannot be placed cleanly, lane
   padding and row height grow and the layout is repeated (up to 6 times, 7 while routes
   still conflict, best kept; DD-113). Rounds that are certain to end with conflicts, because more
   arrows have to pass a place than lines run there (`linesMissing` in `routing.ts`), are passed over
   when three or more follow each other, and drawn only if no later one comes out clean. Where all of
   them end with conflicts, room is added in the direction that lacks lines alone (`roomWhereMissing`,
   DD-154);
   for a label alone only while the drawing has taken less than 2,000,000 steps of the
   router's search, a count that is the same on every machine (DD-066). A long label counts
   in these rounds as if it had one line (`labelOnOneLine` in `labelling.ts`), and the first
   round is drawn that is as good with two lines as the chosen one is with one: two lines
   save rounds and buy none (DD-156). A first round that leaves a label without a clear place,
   with no arrows in conflict, is drawn again with one line for every label (the hint
   `oneLine`), and where that reports less the rounds go on from it (`firstOnOneLine`); not
   in a drawing that is made narrower to fit a width. With
   `limits.work` the search stops at that many steps (`limit` of the request,
   a `LayoutError` from `routesearch.ts`): the first routing passes the error on, and a
   second routing of a pass, a later pass, or a width fit ends there with the best drawing so far. `limits` on
   lanes, steps, and arrows are checked before the first stage (DD-073).
7. **Labels** (`label` in `labelling.ts`, `placeLabels` in `labels.ts`; DD-142): clear of nodes, other labels (8 px apart), and other edges'
   lines; on the arrow's own stretches first; among the free spots the one nearest to
   the source along the route, a spot beside the line counting as one 48 px further
   on; a decision is tested as its diamond, so a label may sit right beside a tip
   (DD-062). A label with no such spot takes the nearest free one around its line: a
   spot of its own within 40 px rather than lying across another arrow, and any free
   spot within 160 px rather than lying over a step (DD-063). The places
   on and beside the line (`candidatesAlong`) and their order (`inOrder`) are in `labelplaces.ts`;
   they are made only as far along the line as they are asked for (`placesAlong`, DD-165), since
   most labels take one near its start. The spots around a line (`spotsAround`) and the test of a
   place (`standsFree`, `isPlain`) are in `labels.ts`, apart from
   each other. A test asks what is near its place (`groundOf`: the steps and labels by the cells
   they lie in, the lines by the straight tracks they run on), so that the time grows with
   the number of places tried and hardly with what else the drawing holds.
8. **Width fitting**: with `maxWidth`, steps 2 to 7 repeat with narrower wrapping
   (DD-035); a share at which everything stands as in a drawing already made, with and
   without more room, is skipped (DD-066, DD-140).
9. **Orientation**: everything above works in flow space, where the flow runs down. For
   horizontal lanes every node's width and height are swapped (bars excepted), lanes are
   sized for their stacked title lines, the header band is as wide as the widest title,
   and `finish` turns the finished result (DD-043).
10. **Title** (DD-081): after the width fit and in the drawing's orientation,
   `withTitle` adds the visible title in a band of its own above everything
   (`titleBand` in `metrics.ts`: bold, `TITLE_SIZE_RATIO` = 4/3 of the font size,
   wrapped to the drawing's width with the options' measure): `offsetY` reaches up by
   the band's height (for vertical lanes too), `width` grows only for a word wider than
   the drawing, and `LayoutResult.title` carries the text, its lines, and the band's
   size. Nothing else moves.

Kits (join bars gathering four or more arrows into a step in their own lane) are ranked
as late as possible, right above that step (DD-042), when both are in one phase. Grids
of equivalent steps and records beside their steps are made within one phase only
(DD-075).

A step across lanes (DD-124) takes the first row that is free in every lane it covers
and marks the cell of each taken (`ranks.ts`), so no step and no grid (`packing.ts`
leaves it out) lands beside it. `positions.ts` stretches its box from half a step before
the line of its first lane to half a step beyond that of its last; the first lane needs
the left half of a step beside its line, the last the right half, the lanes between
nothing of their own. When its lanes are not neighbours, its row is taken over its whole
reach, the lanes in between included, and each run of neighbouring lanes (`laneRuns`,
`helpers.ts`) is a box (`PositionedNode.parts`), with the name wrapped at that box's width;
what joins two boxes is a stretch at the middle of the row (`PositionedNode.joins`,
`spanStrip` thick), where the tie is drawn. The renderer draws the boxes in the layer of
the boxes and the tie under the arrows: two thin lines in `spanTie`, with the gaps where
arrows cross from `tiePieces` in `linemarks.ts`. Across vertical lanes `placement.ts` places the lanes once
before the rows are sized, and `boxWidths` gives the width of each such box (the narrowest
part's with lanes in between): `stepSizes` in `metrics.ts` wraps the name at it, and the step
keeps its width with the height of those lines. A word wider than that box is
broken, since the box does not grow with it (`wordWidth`, DD-155).

## Routing (`router.ts`, `routegrid.ts`, `routesearch.ts`, `routemend.ts`), and the evening of the lines (`routeslide.ts`)

The router knows boxes, links, and bands (DD-145); below they are called by what they are in a swimlane: steps,
arrows, and lanes. `router.ts` routes the arrows one after another: `startRouting` builds the grid and an
empty record of who runs where (`routegrid.ts`), `routingOrder` puts the arrows that can
be one straight line first and then the short ones (DD-074), and for each arrow `findRoute` takes the ports it may use (`usablePorts`, `endAnchors`),
the routed arrows it may run with (`sharedTrees`), and searches near its ends before the
whole grid (`searchRoute` in `routesearch.ts`); `searchAgain` (`routemend.ts`) mends
the route where it wrongs a routed arrow; `commitRoute` records the route.

In the end labelling (`even` in `labelling.ts`, `slide` in `routeslide.ts`; DD-136, DD-142) evens the lines of the layout that is drawn, without
any search: a stretch beside a lane's boundary, with all arrows that share it, goes to a
free track of the same gap, on its own side next to the boundary, or on the side with fewer
lines when it joins the two lanes (DD-129). It moves only where no line, step, or
arrowhead is in between and no line then runs close beside another, so nothing crosses that
did not. After each move `labelsAfterSlide` (`labels.ts`) takes the labels along; where one of
them finds no place, the stretch stays. Such a refusal is kept with the places and arrows that
it was read from, and the move is not asked for again until a move changes one of them; the
steps, labels and lines of a drawing are indexed once for all the moves that are asked of it,
and only the tracks of the lines that moved are made again (DD-165).

A* search on a sparse grid made of gutter tracks (beside lane boundaries and between
packed columns), corridor tracks (between rows), and the lines through node ports.

```
 Lane A        |        Lane B
 [Node A]---+  |
            |  |  <- gutter tracks
 -----------+--|-------------  <- corridor tracks
               |    v
               |  [Node B]
```

- Each port serves one edge, except where sharing is allowed: arrows into the same node
  merge (DD-019); busy steps bundle their outgoing arrows; a fork's branches into one
  column share their drop; a packed group's arrows into one bar merge (DD-033). Only
  arrows of one kind (line style and heads) share, and a step that sends to three or
  more other lanes broadcasts through one trunk (DD-048).
- When an arrow ends at a port, ports within 16 px on that side stay free for arrows
  that merge with it; next to an exit, only exits may follow (DD-048).
- Costs: length, bends, crossings, running close to other edges, going against the
  flow; very high costs for shared segments and touching bends. Decisions prefer tips,
  then slanted sides with the flow (DD-028). Arrows may cross other steps' bars (DD-036).
- A crossing costs 25 px of length; crossing an arrow of one's own two steps (or the
  line such arrows share) 250, so two branches of a decision leave side by side rather
  than cross; crossing where an arrow leaves its step or where its label goes 300; right
  before an arrowhead 600 (DD-074).
- An arrow whose two steps stand on one row, or one below the other, with no step
  between is routed first: the two sides that face each other are its own (`straightLine`,
  DD-074; not loops, bars, or packed parts). The others follow shortest first. Each search
  first runs in a window around its two nodes, then a four times wider one, and uses the
  whole grid only when needed; buffers and a typed-array queue are reused (DD-033, DD-039).
- Work that depends on less than a step is done once (DD-091): per search, a table of
  which owners are foes (kin asked on the first crossing) and the heuristic per point;
  per grid, a bit per point for each direction a route may move on (`Grid.moves`) and
  two bits per line for a close neighbouring line (`closeX`, `closeY`); per routing,
  where each port meets the grid (`reaches`) and how many bundles pass each point twice
  or more (`bundleTrunks`). The queue keeps f beside each entry in the heap; ties go to
  the earlier entry, so the search is the same whatever the heap's layout. The part of
  a tree an arrow may use is a list (`TreePart`), and `growTree` lives with the trees in
  `routesearch.ts`. Drawings and the count of steps are as before, byte for byte.
- All arrows into a kit merge into one trunk, whatever lane they come from (DD-042);
  a loop into it keeps its own way, as it does into any other step (DD-014, DD-113).
- A conflict costs more than any clean route across the drawing (at least 10 000), so
  long routes on large diagrams are not mistaken for conflicts (DD-042). The grid is
  built box by box with binary search.
- Arrows of a bundle or merge group grow a tree: a later arrow starts or ends anywhere on
  the arrows already routed, and its window covers only its own other end (DD-039). An
  arrow that could join only by climbing against the flow is searched again in the wider
  window, where up to eight arrows enter the step (DD-074).
- A stretch that arrows share belongs to their trunk, not to the arrow routed last: a
  bundle's trunk is a foe to every arrow outside the bundle, a merge's trunk to every
  arrow outside the merge, so an arrow that may share with one of them does not follow
  the others (DD-061). A step whose free ports cannot reach the grid shares a used
  port rather than getting a direct line. Before that, a decision offers its free slant
  ports with stubs that pass over the unusable lines in the whole clearance of its box,
  not only within 4 px of the port: a slant port lies inside the box's corner (DD-121).
- Packed steps take arrows in on the left above the middle and out on the right below it.
  Other arrows avoid bending where those stubs end (DD-044), and passing straight over
  the end of a stub into a part, unless they climb (15 px, `Grid.reservedIn`, DD-095):
  a kit's trunk then runs on the near line of the gap and the arrows into the next
  column on the far one, without crossing it twice. The tracks between packed columns
  follow the column slots, so all groups of a lane share them.
- A route that crosses a routed arrow twice, or runs close against one in the opposite
  direction (closer than 16 px for 40 px or more), is mended before it is recorded
  (DD-095): the grid names the owners it passes over twice or runs beside
  (`suspects`), the lines tell which arrows it wrongs (`lineFaults`, as
  `tools/readability.mjs` counts), and the stretches over which it does so are searched
  again, shortest first, at most three (`mendStretch`): from 8 grid points before to 8
  after, within 8 grid lines, with 250 px more for crossing a wronged arrow (or its
  trunk) and 1 px more per pixel beside one. The mend is kept when it wrongs fewer
  arrows and adds no conflict, crossing of its own steps, climb, step aside, or crossing
  at a head. A second search stops after twice the steps of the first, and all of them
  take at most 5% of the first searches' steps plus 20,000; they count in `work`. A
  routing that ends with conflicts is done once more without mending, up to 1,000,000
  steps, and the one with fewer conflicts is kept (`routeEdges`, `routeAll`); the first
  one where the limit of the request ends the second (DD-073).
- A route that steps aside (a piece across, a piece along, a piece back onto the same
  line) is made straight where no other arrow runs on that line, when that leaves fewer
  steps aside and wrongs no more arrows, crosses no more arrows of its own steps, and no
  more at heads (`straightenAsides`, DD-097; no search).
- A step across lanes (DD-124) gets the lanes from the request (`Request.bands`, given
  only then). `meetingPart` (`routegrid.ts`) says where it meets each connected node:
  over the lane of a step under it, at that step's line; over the lanes another such
  step covers too; over the lane at the end that faces a step beside it. The usual
  spread of top and bottom ports stands around each such point (`connectedOffsets`),
  and `overItsBand` keeps an arrow to the ports there, falling back to every port when
  none reaches. The box blocks passing arrows as any box. With lanes in between, only the
  solid parts are boxes (`solidExtents`) and carry ports; `meetingPart` picks the part
  under the other node or the nearest one (the earlier of two as near). Each join
  is a fork/join bar to the grid (`tieExtents`, DD-036): crossed upright at the cost of
  crossing an arrow (`TIE_CROSSING_COST`) and 200 more outside its middle, where the
  tint is full (`tieEdgeCost`), never along, and not by the step's own arrows.

## Renderer (`renderer.ts`)

Writes the SVG as a string: `<title>` (the `title` line's text, else the option; DD-081)
and `<desc>` (DD-013), the arrowhead marker, the visible title in its band at the top
left (`suiren-title`, hidden from assistive technology since `<title>` says it),
lanes (title rules, dashed separators, solid where a group of lanes begins or ends),
the names of the groups (each on a rule as long as its group; DD-076), phases (the
band of their titles, a line where each begins, each title beside a rule as long as
its band: the look of lane names in the other orientation; DD-075), edges (rounded
bends, dashed loops, tag-shaped labels; DD-018; dotted, thick, two-way, and headless
lines; DD-048), crossing gaps and
junction dots from `linemarks.ts` (the less important line yields; DD-048), then nodes
(shapes with hard shadows, ink start/end; DD-026), and a legend under the drawing when
the source has `legend` lines. A node's text is one block centered in its shape: the
name (`<tspan font-weight="bold">N.</tspan>` before its first line when numbered, bold
when marked), and with a note a `suiren-note-rule` hairline as wide as `textWidth` and
a `suiren-node-note` text of the paragraphs, a gap between two; the renderer takes
the note's line height and gaps from `noteSpacing` of `metrics.ts`, as the layout does
(DD-078). A
marked step's outline is 2.5 times as thick (`suiren-marked`), its inner lines are not
(DD-080).
Every node is a `<g class="suiren-node-group" data-id>` and every edge a
`<g class="suiren-edge-group" data-from data-to>`. Options add a style that follows
the reader (`theme: "auto"`: the dark colors under `prefers-color-scheme: dark`,
DD-021, then the system's colors under `forced-colors: active`, DD-073; `colorRules`
has a rule for everything that is drawn in a color, which a test requires) or a hover
and path-tracing style (`interactive`, DD-027, DD-031; no fading under
`prefers-reduced-motion`); every style rule is scoped to the diagram's ID. Interactive diagrams are
figures whose steps are named and described for screen readers, from
`accessibility.ts` (DD-045). The root's `lang` is the language of the generated words
(`locale`); in a diagram whose text holds kana every text element carries `lang="ja"`, so
browsers draw Han characters in their Japanese forms (DD-117). Geometry is rounded to two
decimals. All text goes through `escapeXml()`, which leaves out what XML forbids, and
names in comments through `commentText()`, so the file is well-formed whatever the text
is (DD-059). `part: "header"` draws only the lane name band and `part: "body"` the rest;
`scroll.ts` stacks them in a scroll box whose header row is `position: sticky` (DD-037).
`part: "title"` draws only the title's band, which the other two leave out; the scroll
box puts it above the sticky row, so it scrolls away (DD-081).
With horizontal lanes the header is a column at the left: rows, a vertical rule beside
each title, upright bars, and a sticky column in the scroll box (DD-043).
Dashed and dotted arrows that join others of their look on the way into their step are
drawn from the head back to the start (`dashedFromHead`), with the head as the marker
at the path's start: dashes are counted from where a path begins, and counted from
each arrow's own start they filled each other's gaps on the shared stretch, which then
read as a solid line (DD-075).
A connector (DD-049) is drawn as two 18 px stubs with tags naming the other end, placed
clear of steps, lines, labels, and other tags (`tagPlace` in `connectortags.ts`: five places at the stub, then
a grid around its end; a tag never lies on a step, and covers a line, a label, or another
tag only where nothing nearby is free). A tag away from its stub is joined to it by a thin
link in the tag's group (`tagLink`: straight, else with one bend); a place whose link
crosses no step and no other tag goes before one without such a way, whose tag has no
link. Junction dots and crossing gaps leave it out. In interactive diagrams the tags are focusable links that `suiren/interactive`
follows to the other end.
Class hooks (`suiren-*`) are named in the guide.

## Measures of a drawing (`evaluation.ts`, DD-137)

The integrating part compares its rounds by `better(a, b, order)`: the first sum of the order in which the two
drawings differ decides. Its orders (`ORDERS`, DD-143) read only the size and what the routing and the labelling
report of their work, which `plainSums` gives without a look at the lines.

The full evaluation stands beside the tool, with the tests (`test/evaluation.js`, DD-147).
`evaluate(drawing)` reads boxes, lines, and labels as drawn (a `LayoutResult`, or the same
few fields written by hand) and gives data: for each arrow its corners, the side and the part
of the side of both ends, its length, its crossings, the arrows it lies on, and how much of its line
its text leaves bare (less than 20 px: the text hides the line, DD-146); two arrowheads
right beside each other on one side of a step; for the gap about each boundary of two lanes
the lines that run in it and those that have room; and the sums, with an order for them (`ORDER`).
The measures move nothing. An order of the integrating part that names a sum of the lines needs this evaluation
handed in with the parts (`Parts.evaluate`), and has every round measured in full; without it the order is
refused. The pieces of the lines are sorted by where
they stand, and lines on exactly one stretch are one track, so that a layout can afford to measure a large diagram.

## Errors

`SwimlaneProcessingError` (`src/types.ts`) with `type` (`ParseError` or `LayoutError`),
`message`, and for parse errors `line` and `column`. Invalid options throw `RangeError`
before any work (`src/options.ts`, DD-108): `Option 'name' must be <what is allowed>,
got <value>`; unknown names are ignored except inside `limits`, `colors`, `darkColors`.
The CLI prints errors as `file:line:column: message`.

**What comes in from outside is checked once, where it comes in** (DD-152); inside, the parts
trust each other. There are four doors: the text of a diagram (the reading, `parser.ts`),
options (the first lines of each exported function, `options.ts`), content handed to
`layout`, `suggestLaneOrder`, or `suggestLaneSwap`, and a drawing handed to `renderLayout`,
`scrollableHtml`, or `lineAnchors`. The last two are functions in `index.ts` that call
`checkContent` or `checkDrawing` (`entrance.ts`) and then the function of the same work
inside, which the package's own functions call without a check; `lineAnchors` reads the steps
of a drawing alone and asks for those alone (`checkSteps`). A refusal is a `RangeError`:
`Argument 'content.nodes[2].lane' must be <what is allowed>, got <value>`.

## Differences between versions (`diff.ts`, DD-090)

Both versions are parsed (`parse` and `locate`, which also gives where each arrow is
first written, `SourceLocations.edges`). Lanes are matched by alias, steps by ID, arrows
by their steps, label, and kind; a step that stays is changed when its shape, note,
link, or emphasis differ. Steps with the same id (DD-130) are matched before that: `withIds`
gives those of the old version the IDs they have in the new one, arrows included, so that
nothing after it knows of ids, and what still differs is the name and the lane. A renamed
step's name before (`oldName`) goes through `layout()` to the accessible text. The **united diagram** is the new version with each part of
the old one that is gone put back right after the part before it in the old version
(lanes, steps, arrows; the phase of a removed step too), every part that differs
carrying `change`; a removed lane that would split a group of lanes, or stand among the
lanes of a step across lanes, goes after them, and on until it stands among neither
(`drawnOrder`). It is laid out and rendered as any diagram, so the layout's invariants hold for
it; the stages only carry `change` to the positioned lanes, steps, and arrows
(`positions.ts`, `finishing.ts`), and a removed step gets no number (`stepNumbers`). The
renderer draws the marks from `LayoutResult` alone: a badge for each part that differs
(`renderBadge`; on an arrow at a place clear of steps, labels, and other lines where
there is one, `edgeBadgeCenter`), removed steps hollow, dashed, without shadow, and struck
through, removed arrows thin with struck labels, the hollow dashed rule of a removed
lane, the marks in the legend, their rules for the dark and forced colors, and through
`accessibility.ts` the name, the description, and the steps' descriptions. Without a
difference the united diagram is the new version's parse result itself.

## Markdown and CLI (DD-032)

`markdown.ts` finds ```` ```swimlane [NAME] ```` fences (skipping other fences) and either
replaces them with scroll boxes (`renderMarkdown`) or returns SVG files plus the document
with `<!-- suiren:begin NAME -->` image regions (`syncMarkdownImages`). `cli.ts` reads
every input as UTF-8 first (`readInputs`), draws or checks, and then writes the files of
a run all at once (`writeOutputs`: judged, written under temporary names, renamed into
place; DD-123); `--check` only compares, for CI; `-` stands for standard input and output,
`check --json` prints findings for programs, `diff` draws two versions as one picture
with the changes in words on standard error (DD-090), and `--watch` runs a command again when a
file changes (DD-069). One table, `COMMANDS`, says what each command takes: its options
(any other is a usage error), its own help, and an example (DD-102). `markdown-it.ts` and `remark.ts` (DD-050) render
one block at a time with `renderSwimlaneHtml`: the first wraps markdown-it's fence rule,
the second replaces `code` nodes in the syntax tree with `html` nodes. The VS Code extension
(`vscode/`, DD-052) hands the first to VS Code's Markdown preview, with its settings as
`defaultMode`, `theme`, and `interactive`, and adds `suiren/interactive` as a preview
script. Both previews follow the editor (DD-055): the Markdown preview through line
anchors that VS Code's own scroll sync uses, the `.swim` preview through the same map in
its own script, with the step under the cursor scrolled into view. The `.swim` preview
zooms by drawing its two SVGs at a scale of their view boxes (DD-056), and its map is
measured again after each zoom. The Markdown preview's script zooms each diagram the same
way (DD-094; limits, step, words, and the drawing at a scale are `vscode/zoom.js`, shared
by both scripts), keeps each diagram's zoom by its id across VS Code's updates of the page
(which patch the elements in place), and moves the line anchors with the drawing:
markdown.ts put each at its row less the lane names less 8 px, so at a scale `s` it goes to `(top + 8) · s − 8` below the buttons.

Help while writing (DD-070) rests on two things the core gives: `locate()` tells for
every mention of a step where its name is (past the lane and the shape markers), and
`checkFixes()` turns a finding of the check into edits of the source. From them
`swim.mjs` makes what completion offers, the edits that rename a step or a lane (kept
only if the diagram is otherwise the same after them), and quick fixes; `extension.cjs`
hands them to VS Code. The `.swim` preview and saved files are drawn on a worker thread:
the page starts empty, says `ready`, and gets its drawing as a message; a newer text
stops the drawing of an older one with its thread. A PNG is drawn by the preview's
page on a canvas from the SVG the extension sends it.
