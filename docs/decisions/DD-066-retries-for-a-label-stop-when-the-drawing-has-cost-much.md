# DD-066: Retries for a Label Stop When the Drawing Has Cost Much

**Status**: Current. Refines the retries of DD-029 and the width fitting of DD-035.

**Problem** (DD-058, finding 6): a layout is routed again with more room while its
score is not zero, up to six times, and with `maxWidth` the whole of that up to five
times with narrower wrapping: thirty passes of the router at most. A typical diagram
takes 14 ms and nobody notices. A dense one pays thirty times for a pass that is
already slow: `richDiagram(1942)` (27 steps, 50 arrows) took 5.4 s in the screen mode,
eighteen passes for one label that lay across a line before and after; of 96 random
diagrams of 60 to 119 steps with two arrows per step, the slowest took 59 s.

Measured first, on 2,400 layouts of the usual random diagrams (four modes): the
retries are worth their price. Of 210 retry loops that began with a label across a
line, 178 ended clean, and of 74 that began with arrows sharing a stretch, 68 did; the
best pass was the second in 126 loops, the third in 71, the fourth to sixth in 65. So
"stop when a pass brings nothing" is no rule (it would lose a quarter of the gains),
and the retries cannot simply go. 95% of the time of a slow layout is the router's
search itself.

**Decision**:
1. **The router counts its work** (`work` in its output: steps of the search over all
   arrows), and the layout adds it up over all passes of one drawing
   (`layoutWithEffort()` in `layout.ts` returns passes and work; for tests and tools,
   not exported from the package). Work is the same on every machine; time is not.
2. **For a label, another pass is tried only while the drawing has taken less than
   2,000,000 steps** (`LABEL_RETRY_WORK`). A diagram of thirty steps takes ten to a
   hundred thousand steps a pass and never gets there: all 4,000 layouts of 1,000
   random diagrams draw exactly as before.
3. **While arrows share a stretch, another pass is always tried**, as before. A limit
   there was tried and thrown out: one diagram of 80 steps kept 641 conflicts in a
   width fit that began after the work was spent.
4. **A width fit that breaks no line differently is skipped** (since DD-140 one that places nothing differently): with
   the same lines for every step and lane title, and the same lane padding, it would
   draw what is drawn already. Results are identical; of the fits of 600 fitted
   layouts, 14% were such repeats.

Result: `richDiagram(1942)` in the screen mode takes 1.9 s instead of 5.4 s (8 passes
instead of 18). The 96 large dense diagrams take 200 s instead of 378 s, the slowest
32 s instead of 59 s; none has a fault before or after, and 38 labels instead of 12
lie across a line. The samples and the usual random diagrams draw the same, byte for
byte.

**Budgets** (`test/effort.test.js`): passes and work of the samples and of twenty
seeded diagrams may only go down, like the readability budgets (DD-048). A change
that makes routing dearer, or retries more frequent, fails a test that names the
heaviest samples; no test depends on a clock.

**What is left**: the cost of one pass on a dense diagram (a pass with more room takes
up to twice as long as the first, and a dense diagram of a hundred steps takes
seconds per pass). That is the router's search and its tracks (made faster in DD-091).

**Alternatives considered**:
- A limit in time → the drawing would depend on the machine and on what else it is
  doing; the golden SVGs could not be trusted
- One limit for labels and conflicts → see 3
- Stopping after a pass that improves nothing → loses a quarter of the gains (above)
- Fewer retries for everyone → the usual diagrams are the ones the retries serve
  best, and they cost them milliseconds
- Choosing the width fit from first passes only, then retrying once → the retries
  widen the lanes, so the fit chosen could miss `maxWidth` after all

**Rationale**: A blemish is worth a few more milliseconds, not a minute; a fault is
worth the minute. Counting work makes that rule exact and the same everywhere, and
gives the suite a budget that needs no stopwatch.

**Note** (2026-12-27): a long label, which can have two lines
([DD-156](DD-156-a-long-label-on-two-lines.md)), counts in the rounds for a label as if it
had one. The rounds with more room are tried and the best is chosen by what the labels
would report with one line each (`labelOnOneLine` in `src/labelling.ts`); then the first
round is drawn that is as good with two lines as the chosen one is with one. Where more
room gives only the two lines a place, the first round stays: a seeded drawing was 630 ×
4350 for one such label instead of 508 × 2550. Where two lines have their place sooner,
the drawing is that sooner round. A first round without a fault is drawn as it is.
