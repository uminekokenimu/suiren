# DD-060: Supported Node.js Versions and Upkeep of the Tools

**Status**: Current. Replaces the decision of 2026-10-01 "CI on Node 20 and 22";
chosen by this review on 2026-11-18.

**Problem** (DD-058, finding 6): Node 20 reached its end of life on 2026-04-30, the
workflows' actions targeted a runtime that GitHub had retired, one development
dependency had an advisory, and the pinned playwright-core no longer found a newer
installed Chromium. Nothing was broken yet; everything was aging.

**Decision**:
1. **Supported are the Node.js versions that still get fixes** (LTS and maintenance in
   the [release schedule](https://github.com/nodejs/Release)): today 22, 24, and 26.
   `engines` names the oldest; CI runs the fast tier on each, and coverage, the
   freshness checks, the heavy tier, and the visual check on the oldest. A version is dropped when its support ends.
2. **TypeScript 7**: the build takes 0.4 s instead of 3 s, and every emitted `.js` and
   `.d.ts` file is byte for byte what TypeScript 5.9 wrote. It needs `rootDir` and
   `types: ["node"]` in `tsconfig.json`, and `--ignoreConfig` where files are named on
   the command line (`test/typecheck.test.js`).
3. **playwright-core is pinned**; when its Chromium and an installed one drift
   apart, `tools/browser.mjs` falls back to the
   Chromium linked in `PLAYWRIGHT_BROWSERS_PATH`. CI installs the matching browser
   itself.
4. **Dependabot** proposes updates of the development dependencies and of the actions
   once a month, one grouped pull request each; CI judges them. It leaves out new
   major versions of `@types/node`: the types stay at the oldest supported Node.js, so
   that the type check refuses what that version lacks, as `@types/vscode` stays at
   the oldest VS Code (DD-070). Its first run proposed `@types/node` 26.
5. **The package carries no source maps**: they pointed to `src/`, which is not in the
   package (413 kB unpacked instead of 729 kB).
6. **Names in the README and the changelog are checked**: a function or constant
   written there as code must be exported (`test/docs.test.js`); `wrapText()` was
   listed and is now exported.

**Alternatives considered**:
- Keeping Node 20 until something breaks → the suite passes on it today, but it gets
  no security fixes, and a requirement that is lowered later is harder to raise
- Testing only the oldest and the newest version → a third job costs a minute
- TypeScript 6 → the same changes to `tsconfig.json` without the faster compiler
- Shipping `src/` so that the maps work → 346 kB for a debugging aid that the readable,
  unminified `dist/` hardly needs

**Rationale**: A library without runtime dependencies ages only through its platform
and its tools. Naming the rule (versions that still get fixes) instead of numbers
makes the next change a routine, and Dependabot with CI turns the rest into a monthly
look at one pull request.
