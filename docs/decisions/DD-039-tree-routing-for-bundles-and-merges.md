# DD-039: Tree Routing for Bundles and Merges

**Decision**: An arrow whose fan-out bundle or merge group already has routed arrows
(DD-019, DD-033) may start anywhere on them (bundle) or end anywhere on them (merge), as
in a tree. Following the tree costs what merging along it costs, so routes stay the same
kind as before; the search window covers only the arrow's own other end and the nearest
point of the tree. When the window finds nothing clean, a window four times wider is
tried before the whole grid. The search queue is a binary heap over typed arrays.

**Rationale**: The realistic 1000-part sample (a machine from its bill of
materials) has about 2000 arrows, most of them from one purchase order to hundreds of
parts or from parts into kits. Each one was searched from the shared node across the whole
diagram: a 200-part version took 88 s. With the tree, the same diagram takes about 4 s, and
the 1000-part one lays out in about a minute and a half.
