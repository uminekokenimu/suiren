# DD-113: What the Fresh Seeds of 2026-12-07 Showed

**Status**: Current. The job `fresh` of the heavy workflow failed
with the seeds after 20261207. This records the seed, the cause, and a fix at
the cause, and then runs of the fresh-seed tests on at least 20 other seed bases, with
a fix for what else they showed.

**The failure**: seed 20261238 with hostile text, in "lay out and render with a title"
and "draw as well-formed XML with names that are hard on it": `Node 'L0: 請求書発行' is
used as both parallel and end`. The generator of rich random diagrams keeps the names
of a lane's steps apart before it adds hostile text. One step got a byte order mark
after its name, which the parser trims (as it should: an invisible mark at the end of a
name names nothing new). That step then had the name of another step of its lane, one
of another shape. A fault of the test's generator, not of suiren: it now keeps the
names apart as the parser reads them, after the hostile text. Only seeds that broke
draw differently.

**Other bases**: 22 bases 80 apart (20261287 to 20262967, 1,760 seeds that do not
overlap), each run as the job runs them. Before: 11 of the 22 failed, 3 of them by the
same fault of the generator, 8 by the faults below (all 8 as well on the build before
DD-095). The faults, and what was done:

1. **Lines counted without a lone carriage return** (base 20262247, a damaged diagram):
   the check of DD-058 counted lines at line feeds only, while a carriage return alone
   ends a line (DD-073); the parser's error at line 4 of a source with three line feeds
   was right. The test was wrong and counts as the parser does.
2. **A loop into a kit shared its trunk** (seed 20262531, phases and records): a kit (a
   join bar with four arrows in or more, DD-042) merges all arrows into it, and the
   router's merge group of a kit did not tell a loop (an arrow back up into the bar,
   drawn dashed) from the others, which the drawing's rule forbids (DD-014). The kit's
   group now holds loops apart, as every other group does.
3. **Dense single lanes with routes over each other** (seeds 20261572, 20262107,
   20262664, and with notes in 600 px 20261813): one lane of 39 to 49 arrows came out of
   six passes of the layout with routes over each other (some two thousand conflicts in
   the first pass, 3 to 63 in the sixth). A seventh pass with more room gives none. The
   layout now tries a seventh pass while routes still conflict; for a label alone it
   stays at six. Only drawings that had conflicts change.
4. **A fitted drawing with routes over each other** (seed 20262107 with notes in 600
   px): fitting a width took the first narrower drawing that fit, even with routes over
   each other while the drawing before fitting had none; one narrower still had none.
   A drawing that fits is taken only with no more conflicts than the first.
   When none fits so, the fallback follows the same rule (seed 20270445 with notes and
   phases in 600 px: the narrowest drawing, 496 px, had ten conflicts): it
   is the narrowest drawing with no more conflicts than the first, even wider than asked.
5. **The count of layouts with groups of lanes** (base 20262887: 116, at least 121
   asked): whether the generator makes groups often enough is a property of the known
   seeds; on other bases about one in fourteen has 120 or fewer by chance. The count is
   asked on the known seeds only, as the count of titles that widen a drawing already
   is.

After: 21 of the 22 bases pass. Left: seed 20263013 (phases and records), where one step
sends nine loops back to the steps above it in a single lane; the loops share stubs,
since a step has fewer ports than that and loops are never bundled (the case DD-061
leaves, "beyond what a reader can follow").

**Verification**: `test/property.test.js` holds the generator's names (seed 20261238)
and the count of lines (the damaged source of seed 20262309); `test/routing.test.js` the
kit (seed 20262531); `test/heavy/property.test.js` the seventh pass (20262107) and the
width fit (20261813 and 20262107 with notes in 600 px). Each was seen failing without its
fix. The test of the count of groups was seen failing on base 20262887 and passing after.
