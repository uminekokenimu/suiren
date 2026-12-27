# DD-148: The Sizes and the Plan of the Rows

**Status**: Current. It goes on from [DD-071](DD-071-the-layout-and-the-router-in-parts.md) and concerns the
inside of placement only ([DD-140](DD-140-the-placed-diagram.md)).

**Question**: One object, `Metrics`, held the sizes that follow from the options, and beside them what the
planning finds out later: the tallest step of each row, the room for labels, the tops of the rows, the width
at which the name of a step across lanes wraps. These fields began empty and were filled one after the other.
A function that read one of them was right only after the step that filled it, and nothing but comments said
so: the top of a row, asked for too early, came out as a likely number instead of an error. How can the
order be seen, and held?

**Decision**:
1. **`Metrics` is what follows from the options and the texts alone.** It is complete before the first step
   gets a row, and no later step of the planning adds to it.
2. **What a step of the planning finds out, it returns, and whatever needs it takes it.** Each has a type of
   its own, so asking too early does not compile, and there are no values that stand in for missing ones:

   | Type | What it says | Made by | Needed for |
   |---|---|---|---|
   | `RowPlan` | the height of a row, the tallest step of each, the rows of the phases | `planLayout` | the room for labels |
   | `RoomyRowPlan` | also the room that labels need below rows and in lanes (DD-063) | `withLabelRoom` | the places of the rows |
   | `PlacedRows` | the rows with their tops, and the lines between phases | `placeRows` | `rowTop`, `rowCenter`, the phases, the steps |

3. **The size of a step is worked out once**, and one map of sizes is handed on. It comes in two steps. The
   widths are known first (`stepShapes`), and grids and lanes ask for no more (`StepWidths`). The height of a
   step across lanes follows from the width of its box, and so from the lanes (DD-124): `stepSizes` gives the
   finished sizes, each with the width at which the name wraps, and only these place a step.
4. **More room moves the plan, not the sizes of the steps.** A round with more room (`room`, DD-140) changes
   the padding of the lanes in the sizes and the height of a row in the plan of the rows.

**What follows**: No drawing changes. The functions of `positions.ts` take one or two parameters more, and
these say what has to be known before each of them.

**Limits**: The cache of wrapped lines stays in `Metrics`: it changes no result, and a round with more room
finds the lines of the one before in it.

**Alternatives considered**:
- Optional fields in `Metrics` that are absent until they are filled → each reader would need a check or an
  assertion, and the order would still be found out by running it
- One type of `Metrics` for each stage, each with a few fields more → the order would be held, but the sizes
  and the plan would still go everywhere together, also where only one of them is read
- A cache of sizes beside the functions → it would have to know when the sizes change, which a map that is
  handed on does not

**Implementation**: `src/metrics.ts` (`Metrics`, `stepShapes`, `stepSizes`), `src/positions.ts` (the types of
the rows, `withLabelRoom`, `placeRows`), `src/packing.ts`, `src/placement.ts` (`planLayout`).
