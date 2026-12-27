# DD-150: The Plans of a Drawing Are Held by Its Run

**Status**: Current. It replaces point 4 of [DD-140](DD-140-the-placed-diagram.md) in who keeps the plans;
that the planning stays inside placement holds as before.

**Question**: A drawing takes several rounds, and those with more room ask for the same rows and sizes of the
steps. So placement kept its plans from call to call, in a table of its own beside the function, by the
content object and the settings. `place(content, settings, hints)` looked like a function of what it is given,
and was not: called again with a content that had been changed in between, it gave the places of the old one.
Only a comment said so. Who keeps the plans?

**Decision**:
1. **`place` remembers nothing.** With content, settings, and hints alone it plans afresh each time, and what
   it gives follows from them.
2. **The run that draws one diagram holds the plans.** The integrating part (DD-143) makes a place to keep them
   (`keepPlans(content)` in `src/placement.ts`) and hands it to every call as a fourth, optional argument. It
   lives as long as the run. What is in it is placement's: the integrating part does not look into it.
3. **It is made for one content.** Handed in with another one, it is not used, and nothing is kept in it. The
   content must not be changed while a run lasts; each drawing works on a copy of its own.

**What follows**: No drawing changes, and no plan more is made: 8 for the largest sample in its three modes,
as before. A `place` that a test puts in place of the tool's may leave the fourth argument out.

**Limits**: What is kept is no plain data that a person would write, as DD-138 asks of what passes between
parts. It changes no result, only the time, and a caller can always do without it.

**Alternatives considered**:
- No keeping at all → the usual samples take the same time, but the largest one makes 19 plans instead of 8 and
  takes about 4 % longer
- A function that gives a `place` with its plans inside → the parts would hold something that differs from one
  drawing to the next, and a call would again not show that it remembers
- The plan as data that the integrating part passes on → it would carry what it must not read, and would have
  to know which hints ask for a new one

**Implementation**: `src/placement.ts` (`KeptPlans`, `keepPlans`, `planFor`), `src/integrating.ts` (`Run`).
Tests in `test/placed.test.js`.
