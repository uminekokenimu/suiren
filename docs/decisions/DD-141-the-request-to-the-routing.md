# DD-141: The Request to the Routing

**Status**: Current. It gives asking and routing, two parts of [DD-138](DD-138-the-parts-and-who-may-use-whom.md),
the form that stands between them; a request is made from the placed diagram ([DD-140](DD-140-the-placed-diagram.md)). Point 6 is amended by [DD-147](DD-147-measured-and-checked-beside-the-product.md): a request always
names its lines.

**Question**: What the router was asked was put together in three places: the tracks in placement, the
numbers of the packed groups in the packing, the rest in `layout.ts`. It was made of steps with their types
and lanes, so nobody could ask for lines between boxes that are no swimlane, and where arrows may run could
not be known for steps placed by hand. What is the routing asked, who asks it, and in which words?

**Decision**:
1. **A request** (`Request` in `src/forms.ts`) is plain data that JSON carries unchanged:

   | Holds | Says |
   |---|---|
   | `boxes` | place and size of each box; its `outline` (diamond, pill), whether it is `thin` or lies `across` bands and in which `parts`, its `group`, its `comb` |
   | `links` | which boxes to join, in order; the look of the line, whether it goes `back` against the flow, whether it is `labelled` |
   | `lines` | where lines may run, down the flow and across it, the better ones first, and the boundary they stand about |
   | `bands` | the bands across the flow, only where a box lies across several |
   | `limit` | the steps of the search after which the routing gives up |

2. **It says nothing of swimlanes.** Each word names what the routing does with it: it does not treat a
   decision in a way of its own, but a diamond, whose tips are the best places for an arrow. A word such as
   "lane" would tie the routing to the one picture that has them, and would not say what follows from it.
3. **Asking makes it** (`ask(placed, content, hints)` in `src/asking.ts`), from the placed diagram and the
   content alone. It is the one place that knows both a swimlane and a request: that lines run between lanes,
   between rows, and between the columns of a block, and evenly about the boundary of two lanes or phases. The
   hints are in its signature because a hint on a single arrow would be read there; those of today are
   placement's, and it reads none of them.
4. **The routing has one entrance**, `route(request)` in `src/routing.ts`. It gives `Lines`: one line per link,
   the conflicts, and the work. The layout hands the routing nothing else.
5. **The router reads the request itself** ([DD-145](DD-145-the-router-reads-the-request.md)). Nothing
   behind the entrance puts it into other words, and no other part takes words of the router (labelling
   reads the request, DD-142).
6. **The lines are part of the request.** Which places look right depends on the picture, and whoever asks knows
   it. A request always names them (DD-147); for one written by hand the tests find places between the boxes.
7. **The pitch of the lines and their distance from a box** are in a file of their own, `src/spacing.ts`:
   placement leaves room by them and asking sets the lines by them, and the two may not use each other.

**What follows**: No drawing, no pass, and no step of the search changes. Lines can be drawn for a placed
diagram written by hand, and for boxes that are no swimlane.

**Limits**: The flow of a request runs down, as the router has it. A picture without a flow is not served.

**Alternatives considered**:
- The routing finds the lines from the boxes alone → they come out elsewhere wherever a row is empty or a step
  is narrower than its column, so drawings change
- The words of the router in the layout → the layout would go on knowing them, and would change with them
- The type of a step in place of its outline → each picture of another kind would have to pass its boxes off as
  steps of a process
- `rank` for the place of a line in its gap → the word already means the row of a step; it is `choice`

**Implementation**: `src/forms.ts` (`Request`, `RouteBox`, `RouteLink`, `RouteLine`, `Lines`), `src/asking.ts`,
`src/routing.ts`, `src/layout.ts`. Tests in `test/request.test.js`.

**Note, 2026-12-27**: point 3 gives `ask` the hints as a third parameter. It has two, `ask(placed, content)`: a
parameter that nothing read was taken out. The hints go to placement alone (DD-140), and one on a single
arrow would bring the parameter back. What the layout did here is done by `src/integrating.ts` (DD-143).
