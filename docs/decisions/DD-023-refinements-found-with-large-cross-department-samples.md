# DD-023: Refinements Found with Large Cross-Department Samples

Three larger samples of common business processes across departments (`returns-claims`, `subcontracting`, `agent-sales`; 7 to 9 lanes, about 30 nodes and 30 to 38 edges each) exposed the following and led to these rules:

- **Same-row handoffs only when the row keeps one direction** (refines DD-017). A handoff to another lane stays on the predecessor's row only if it continues in the direction the row is already flowing and no lane in between already has a node on that row. Otherwise it steps down. Without this, a chain such as "register return (CS) → ship back (Customer) → receive (Warehouse)" bounced left and right along one row and drew long lines back over itself.
- **Bars span only their branches** (refines DD-020). A fork stretches over its outgoing branches and a join over its incoming ones; the single edge on the other side reaches the bar anywhere. Before, a fork stretched to its predecessor too, producing bars across empty lanes.
- **Bars count as close for routing order.** Edges are routed shortest first; the distance to a wide bar is now measured from its nearest point, so edges into bars no longer get routed late and lose their natural ports.

**Modeling guidance** (recorded in the samples): give lanes an order that follows the work (customer first, then the departments in the order they act); use a fork/join bar when work really runs in parallel (for example "order confirmation at the supplier" alongside "material supply"); prefer one join bar over duplicated branch labels.
