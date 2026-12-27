# DD-145: The Router Reads the Request

**Status**: Current. It goes on from [DD-141](DD-141-the-request-to-the-routing.md): nothing behind
the entrance of the routing puts the request into other words. Points 4 and 5 are amended by
[DD-147](DD-147-measured-and-checked-beside-the-product.md): the check and the found lines
stand with the tests, and their rules stay.

**Question**: The request to the routing speaks of boxes, links, and lines, but behind the entrance it was
put into the router's own words: steps with their types, lanes, ids that carry a lane before a colon, tracks.
So the router was still the router of a swimlane, and each question it asked had to be answered by passing
a box off as a step. What does the router read?

**Decision**:
1. **The router is a tool of rectangles and points.** It reads the request (`Request` in `src/forms.ts`)
   and nothing else; the entrance hands it on as it is.
2. **What it asked of a swimlane, it asks of a box**:

   | Asked before | Reads now |
   |---|---|
   | the step is a decision, a start, or an end | `outline`: a diamond or a pill |
   | the step is a fork/join bar | `thin` |
   | the lanes a step lies across | `across`, and `bands` for where the stretches begin and end |
   | the lane, cut out of the id | `group`, compared and never read |
   | the map of the packed groups | `comb` |
   | the kind of an arrow, as one text with its heads | `kind` and `heads` |
   | the tracks | `lines`, with `at`, `choice`, and `about` |

3. **Names are free.** The router tells boxes apart by their numbers wherever it puts a key together, so no
   character in an id, a group, or a kind can make two things look like one.
4. **A request is checked before it is routed** (`checkRequest` in `test/requestcheck.js`), in the tests
   alone (DD-147), since one can be written by hand. By the habit for options
   ([DD-108](DD-108-one-rule-for-option-values.md)) the first place that cannot be read is a `RangeError` that names
   it, says what is allowed there, and shows what was given:
   `In the request, 'links[3].to' must be the id of a box, got "stroe"`. Refused are
   - a value of the wrong kind, a number that is none, and a word that is not one of the few;
   - two boxes with one id, a link to a box that is not there, a box without size;
   - a box or a line that does not lie on the ground. The ground begins at 0 both ways, as it does in a placed
     diagram; where it ends a request does not say, so a line far beyond the last box is taken as meant;
   - what contradicts itself: an outline on a thin bar, ties without parts.

   Every request that asking makes passes. The check of the largest sample (1,110 boxes, 2,121 links, 3,466
   lines) takes 0.4 ms, a ten-thousandth of its routing.
5. **A request written by hand gets its lines by one plain rule** in the tests
   (`findLines` in `test/routelines.js`, DD-147), which needs nothing but the boxes:
   - Beside each side of each box is a gap: up to the nearest box that faces it there, or 48 px where none
     does, but not off the ground. So there are lines between the boxes and around all of them.
   - A line runs through the middle of each gap wider than twice the clearance of a box (4 px). Further lines
     stand beside it, a pitch (12 px) apart, at most two on either side, where they are a pitch away from the
     boxes; they are the second and the third choice.
   - Of two lines closer than the pitch one is kept: the better choice, then the one between two boxes, then
     the one in the narrower gap, which has no other place.

   Asking goes on naming its lines, so no swimlane changes.

**What follows**: No drawing, no pass, and no step of the search changes. A new kind of picture needs its own
placing and its own asking, and no change in the router.

**Limits**: The prices of the search are those that were set on swimlanes: the flow runs down, and a link
that climbs without `back` pays for it. Found lines know no columns and no rows, only gaps: a picture that has
them comes out more even when its maker names the lines. They have
room for a few links in each gap. 100 boxes in uneven rows with 99 links at random came out without a conflict;
with 300 boxes and 299 links, most of them long, many links found no way of their own.

**Alternatives considered**:
- An adapter that puts the request into the router's own words, one for each kind of picture → every one of them would have to know
  how the router treats a decision or a lane
- Lines at all edges of the boxes, at a fixed distance → in a gap between two boxes they stand to one side of it
- Found lines for swimlanes too → they come out elsewhere wherever a row is empty or a step is narrower than its
  column, so drawings change (DD-141)
- A `LayoutError` for a bad request → that is the error of a diagram that cannot be drawn; here the caller passed
  a wrong value, as with an option
- Every fault of a request in one error → one after another is enough for what is written once and by few
- A form of the router's own, made from the request → one more set of names for the same things

**Implementation**: `src/router.ts`, `src/routegrid.ts`, `src/routecommit.ts`, `src/routemend.ts`,
`src/routing.ts`,
`test/requestcheck.js`, `test/routelines.js`. Tests in `test/request.test.js`, `test/routerdata.test.js`, `test/slide.test.js`.
