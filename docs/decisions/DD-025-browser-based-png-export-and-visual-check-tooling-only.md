# DD-025: Browser-Based PNG Export and Visual Check (Tooling Only)

**Decision**: `playwright-core` is a devDependency. `tools/png.mjs` (`npm run png -- file.swim`) converts diagrams to PNG with headless Chromium. `tools/visual-check.mjs` (`npm run test:visual`) opens every example in Chromium and measures the text as the browser draws it:

- Errors: a node label sticks out of its shape (rectangle, subprocess sides, data store cap, diamond, pill), a lane title is wider than its lane, an edge label is wider than its background, an edge label covers a node or another label
- Warnings (errors with `--strict`, as in CI): another edge's line runs under an edge label

It writes PNGs in light and dark (the auto theme with a dark preference) and an HTML report to `test-output/visual/`. With `--diff <ref>` it also renders each committed example SVG as it was at `<ref>` and highlights the changed pixels. Before checking, a self-test breaks a known-good diagram in each of these ways and stops if a check does not report it.

**Alternatives considered**:
- PNG from the library in Node → Needs a rasterizer and a font engine; impossible without runtime dependencies (DD-001)
- Committed baseline screenshots → Pixels depend on the fonts and the Chromium version of the machine; baselines from one machine fail on another. Comparing against the SVGs committed at a git ref renders both sides on the same machine, so only real changes show
- Failing CI on pixel differences → Layout changes are usually intended, and the golden SVG tests already catch every unintended change in the output; the pixel diff is for human review

**Rationale**: The layout estimates text widths (DD-002); only a real browser shows whether text fits. The check found that edge labels made of wide Latin letters (such as "WWWWW") overflow their background, and that some edge labels sat on other edges' lines; the second is now fixed (labels slide along their segment when the spot near its start is crossed by another line).
