# DD-147: Measured and Checked Beside the Product

**Status**: Current. It amends [DD-137](DD-137-the-measures-of-a-drawing.md) (points 1, 3, and 6),
[DD-141](DD-141-the-request-to-the-routing.md) (point 6), [DD-143](DD-143-the-integrating-part.md) (points 5
and 7), and [DD-145](DD-145-the-router-reads-the-request.md) (points 4 and 5). Its limit on a content from
outside is amended by [DD-152](DD-152-data-from-outside-is-checked-where-it-comes-in.md): `layout()` checks
such a content where it comes in.

**Question**: Some code of `src/` is run by the tests alone, yet it is in the package, and a reader takes it for a
step of every drawing. Where does it belong?

**Decision**:
1. **The check of a request and the found lines are the tests'.** `checkRequest` is in `test/requestcheck.js`,
   `findLines` in `test/routelines.js`. `route(request)` hands the request to the router as it is, and a request
   always names its `lines`.
   - *Why*: the routing has one caller, which hands in what asking made, with its lines; the package exports no
     `route`. The check could find a fault of the tool alone, and nothing ever asked for found lines.
   - *What the tests hold*: every request that the tool makes for the examples passes the check, in every round of
     every mode. Requests written by hand get their lines from `findLines` and are checked before they are routed.
   - *What the check covers*: beside the list of DD-145 also the marks `thin`, `across`, `back`, and `labelled`,
     which are `true` or left out; parts and ties, which lie in their box; and that `lines` are there.
   - *What brings them back*: a second caller of the routing, such as another kind of picture, or requests that
     come from outside the tool. The rules of DD-145 are then the ones to start from.
2. **The full evaluation is beside the product too.** `evaluate`, with the order `ORDER` and the words for what it
   gives, is in `test/evaluation.js`: the yardstick by which the tests look at lines.
   - *Why*: every order of choice reads plain sums (the size, and what the makers of lines and labels report), so
     nothing in the product ever ran it.
   - *What stays*: the orders as data (`ORDERS` in `src/integrating.ts`); `better`, `plainSums`, and `PLAIN_SUMS` in
     `src/evaluation.ts`; the names of all sums (`Whole` in `src/forms.ts`), so that an order can name any of them.
   - *The door*: `Parts.evaluate` of the integrating part. A full evaluation handed in there measures every round
     as soon as one order reads a sum of the lines. The tool hands in none; such an order is then a `RangeError` that names
     the order and the sum, before any round is drawn.
   - *What brings it back*: an order of the tool that reads a full measure, such as the corners. `evaluate` then
     moves into the part "evaluation", and into the parts that the tool hands in.

**What follows**: No drawing, no pass, and no step of the search changes.

**Limits**: `layout()` takes a content that was not made by the reader, and does not check it. Two steps with one id,
or a kind of line or of arrowheads that there is not, met the check of the request as a `RangeError` that spoke
of boxes and links; such a content is now drawn as well as it goes. An arrow to a step that is not there and a lane
that is not there never got as far as the check. A check of contents, if one is wanted, belongs at the entrance of
the layout, in the words of a content.

**Alternatives considered**:
- Keep the check in the product as a net → it costs next to no time, but it stands where only the tool's own data
  passes; over all examples the tests spread the same net
- Keep the evaluation in the product until an order needs it → about 400 lines and 20 KB of the package that no
  drawing uses, and a reader who looks for the place where corners decide
- Write the comparisons of the rounds out by hand → a few lines less; another order could no longer be tried in one
  place
- Without a full evaluation, compare by the sums that are there → `better` passes over a sum that is missing, so
  the order would do nothing and nobody would hear of it
- Export `route`, so that the check has a caller → an entrance that no caller needs, to be kept stable
- Delete the check and the found lines → the tests need both for requests written by hand, and the rules would have to be found again

**Implementation**: `src/routing.ts`, `src/integrating.ts`, `src/evaluation.ts`, `src/forms.ts`;
`test/requestcheck.js`, `test/routelines.js`, `test/evaluation.js`. Tests in `test/request.test.js`,
`test/integrating.test.js`, and `test/evaluation.test.js`.
