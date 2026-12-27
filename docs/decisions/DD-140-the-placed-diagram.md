# DD-140: The Placed Diagram

**Status**: Current. It gives placement and finishing, two parts of [DD-138](DD-138-the-parts-and-who-may-use-whom.md),
the form that stands between them.

**Question**: Where the steps stand was known only inside the layout, spread over the sizes, the rows, and
the grids of its planning, and mixed with the lines that arrows may run on. No picture of the boxes alone
could be made, boxes placed by hand could not be finished, and to see whether two plans were one drawing
took three functions of their own. What does placement give, and what is made from it?

**Decision**:
1. **Placement gives a placed diagram** (`Placed` in `src/forms.ts`): the size of the ground, the lanes and
   their groups, the phases, the rows, the steps, and the blocks. It is plain data that JSON carries
   unchanged. `place(content, settings, hints)` makes it (`src/placement.ts`).
2. **It holds what a person could see in a picture of the boxes.** Rows and blocks are such things: which
   steps stand on one line, how far a row reaches, which steps stand together in columns. They cannot always
   be read off the boxes, since a row can be empty and a column wider than the step in it, and the lines
   for the arrows depend on them. The tracks for the arrows are not in it: they are a means of the routing.
   Nor are the number of a step's row, the measures of texts, or anything else of the planning.
3. **What is to differ on another round is said in hints**, a list: `room`, so many times more of it, and
   `narrow`, names wrapped at a share of the usual width. The integrating part says what it needs and no
   longer changes sizes.
4. **The planning stays inside placement**, kept from call to call by the content and the settings, since the
   rounds with more room ask for the same one. It is not part of what `place` gives. It goes with the
   content, and each drawing works on a copy of its own, so nothing is kept beyond a drawing and a content
   that the caller changes is planned anew. One drawing comes to at most ten plans.
5. **Finishing makes the finished diagram** (`finish(placed, drawn, content)` in `src/finishing.ts`) from the
   placed one, the lines and labels, and the content, and turns it for horizontal lanes. With nothing drawn
   it gives the boxes alone. Title, connectors, and old names are added after it, once the width is known.
6. **Two placed diagrams are compared as data.** For the overview (DD-126) the places decide. For a width fit
   (DD-066) they are compared as they are and with the most room that a retry gives: a lane under a wide title
   can be as wide with narrow padding as with the usual one, and differ only when there is more room.

**What follows**: Without a limit on the work no drawing changes. A width fit that leaves everything where it
was, with and without more room, is no longer routed a second time: before, it was where only the padding, the
name of a phase without steps, or a break that is not used differed. So some fits take fewer rounds, and never
more. With `limits.work`, where the work runs out during a fit, what is spared can go into a narrower round,
and the drawing then comes out narrower than before.

**Limits**: The rows and the blocks have one reader, the making of the request to the routing (DD-141). Labelling
reads three fields: the font size of the labels, the height of the header, and `turned` (DD-142).

**Alternatives considered**:
- Rectangles alone, without rows and blocks → the lines for the arrows would come out elsewhere wherever a
  row is empty or a step narrower than its column
- The tracks as part of the placed diagram, as they are at hand there → nobody could write one by hand, and
  placement would go on working for the router
- A handle on the planning beside the data → each caller would have to carry what it must not read

**Implementation**: `src/forms.ts` (`Placed`, `Row`, `Block`, `Hint`, `Drawn`), `src/placement.ts`,
`src/positions.ts`, `src/finishing.ts`, `src/layout.ts`; the arrows that close a loop, which placement and
finishing both need, in `src/loops.ts`. Tests in `test/placed.test.js`.

**Note, 2026-12-27**: point 4 says that placement keeps its plans from call to call by the content and the
settings. It no longer does: `place` remembers nothing, and the run that draws one diagram holds the plans and
hands them in ([DD-150](DD-150-the-plans-of-a-drawing-are-held-by-its-run.md)). That the planning stays inside
placement, and is no part of what `place` gives, holds as before.
