# DD-022: Opt-In Lane Order Suggestion

**Decision**: `suggestLaneOrder(parseResult)` returns an order of lanes that minimizes the total lane distance of all handoffs (edges between lanes, both directions counted). Up to eight lanes every permutation is tried; beyond that, adjacent swaps are applied while they help. Ties prefer the lane where the process starts on the left, then the order closest to the written one. `laneOrder: "auto"` applies it in `layout()` and `render()`; the default `"source"` keeps the written order.

**Alternatives considered**:
- Reorder lanes by default → Lane order often carries meaning (customer first, back office last); the author decides
- Also penalize handoffs that point left → Tried; business flows go back and forth (request and reply), so direction pushed lanes such as "Customer" to odd places

**Rationale**: When related lanes are far apart, handoffs cross the whole diagram. A suggestion that shortens them helps, as long as the author stays in control.
