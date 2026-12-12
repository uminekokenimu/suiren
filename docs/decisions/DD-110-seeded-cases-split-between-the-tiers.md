# DD-110: Seeded Cases Split Between the Tiers

**Status**: Current. Refines the rule of [DD-041](DD-041-fast-and-heavy-test-tiers.md) for
what belongs to which tier.

**Decision**: A case that runs over many seeds or samples is written once, as a function
of one seed or sample, in `test/tiers.js`, with every seed it covers (`SEEDS`) and the few
the fast tier runs (`FAST`). The fast tests run `FAST`; `test/heavy/property.test.js` runs
the rest, so the two tiers together run every seed, with the same options and assertions.
The fast seeds are cheap ones that still meet every option the generator turns on by the
seed (hostile text, phases, groups, uniform rows); a fast test checks that each is a seed
of its case. Counts over seeds ("titles that wrap among them") are asserted on fixed seeds
in the fast tier and over the whole range in the heavy tier. Seeds named in a test because
they once failed stay in the fast tier: they are regression tests, not sweeps.

Split so far: the rich random diagrams with phases, groups, notes, and titles (DD-057,
DD-075 to DD-081), their damaged copies and hostile names (DD-058, DD-059), the line ends
of 60 diagrams (DD-073), and the connector tags of every sample in the screen mode
(DD-049), and the sound fixes of the check for random diagrams (DD-070, DD-083), whose counts over the seeds are checked on the fast seeds in the fast tier, scaled to their share, and on all seeds in the heavy tier. `heavy.yml` watches every file of `test/` that a heavy test imports, and a fast
test (`test/release.test.js`) checks that it does.

The network guard of the Chromium checks (`tools/browser.mjs`) sees every request that the check itself does not serve, whatever its scheme: an https request fails in the tunnel of the refusing proxy, and an http request is answered by the proxy with a refusal marked by a header, which the guard counts as unserved; the self-test tries both.

Work that tests repeat is done once where nothing is lost: a test that compares two
renders of a diagram for determinism compares the layout it has with one more render, a
seed that several routing tests measure is laid out once, the guide's tests run the
command line in process (`run`, as `test/cli.test.js` does, which also runs it as a
program), and the help is printed once for the two tests of the documents that read it.

**Rationale**: The fast tier had grown to about 100 s of work (CPU) for every edit (the rich
property cases alone 22 s), most of it in sweeps added after DD-041 whose wide part only
a change to the layout or router can break, and the heavy tier runs for every such change
(DD-099). Defining each case once keeps the two tiers from drifting apart, and keeps a
moved seed from being dropped.
