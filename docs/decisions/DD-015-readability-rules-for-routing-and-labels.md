# DD-015: Readability Rules for Routing and Labels

**Decision** (refines DD-010, found by rendering the samples in `examples/business/`):
- Ports on the slanted sides of a diamond cost much more than its four tips, so decisions use tips unless more than four edges touch them.
- Running parallel to another edge closer than 14 px costs extra per pixel, and routing tracks are 10 px apart, so bundles of near-identical lines spread out.
- Using one node side for both incoming and outgoing edges costs extra.
- Crossing another edge at the point where it attaches to a node (right before an arrowhead) costs much more than an ordinary crossing.
- Labels are placed near the source of their edge: on a segment near its start, else beside it, segment by segment. A label must not overlap nodes or labels, and avoids covering other edges when possible.

**Rationale**: Each rule addresses a defect seen in realistic diagrams: ambiguous branches leaving one diamond tip, long double lines that cannot be followed, arrows in and out of the same side, and labels far from the decision they belong to.
