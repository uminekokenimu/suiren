# DD-099: The Heavy Tier Runs for Every Source Change

**Status**: Current. Widens the pull request rule of [DD-041](DD-041-fast-and-heavy-test-tiers.md).

**Decision**: The heavy tier runs on a pull request that changes any file of `src/`, the
heavy tests (`test/heavy/`), their generators (`test/generators.js`, `test/invariants.js`),
the samples that the heavy tests read (`examples/**/*.swim`, `examples/diff/**`, the large samples) and `examples/render-all.mjs`, which the job runs, or `package.json`, `package-lock.json`, `tsconfig.json`. The filter in
`.github/workflows/heavy.yml` is `src/**`, so a module added later is covered without an
edit. A fast-tier test (`test/release.test.js`) reads the filter and fails when a module the
layout imports, directly or through others, and no file that the heavy tests and their helpers read from `examples/` or that the job runs, is not covered.

**Rationale**: The filter named `layout.ts`, `router.ts` and `utils.ts`, but the layout and
router now live in a dozen modules (`placement.ts`, `routemend.ts`, ...); a change to only
one of them skipped the tier that guards them. A list of the right modules goes stale with
the next split; the whole of `src/` cannot. The cost is some CI minutes on changes to
modules that cannot alter a drawing.
