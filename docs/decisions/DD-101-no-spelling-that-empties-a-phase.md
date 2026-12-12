# DD-101: No Spelling That Empties a Phase

**Status**: Current. Found by the properties over random diagrams (`test/sweeps.js`,
heavy seed 28).

**Context**: For names written two ways (`similar-names`, `variant-names`; DD-068), the
check offers one fix per spelling: every other spelling becomes this one (DD-070). The
steps then are one step, which belongs to the phase under which it is written first
(DD-075). Where the two spellings stood in different phases and one of them was the only
step of its phase, either fix left that phase without steps: the band disappeared from
the drawing and the check warned `empty-phase`, a warning the fix itself had made. The
fixes are held to adding no warning (`test/check.test.js`).

**Decision**: A spelling fix that makes steps of several phases one is not offered when
the edited source has a phase without steps that had some before. Where every such fix
does so, the finding has no fix; the person decides which phase the step belongs to.
Steps of one phase, and merges that leave every phase a step, are offered as before.

**Consequences**: The cost is one parse of the edited source, only for findings whose
steps lie in several phases. The finding itself is unchanged.
