/**
 * The PNG/PDF export tool's argument checks (DD-025, DD-051). They run before
 * Chromium starts, so they need no browser; the exports themselves are
 * checked in Chromium by the visual check.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const tool = fileURLToPath(new URL("../tools/png.mjs", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [tool, ...args], { encoding: "utf8" });

describe("tools/png.mjs arguments", () => {
  it("prints the usage and exits 2 without files", () => {
    const r = run();
    assert.strictEqual(r.status, 2);
    assert.match(r.stderr, /Usage: node tools\/png\.mjs \[--format png\|pdf\]/);
  });

  for (const [args, message] of [
    [["--format", "svg", "a.swim"], /--format must be png or pdf/],
    [["--mode", "poster", "a.swim"], /--mode must be document, screen, or overview/],
    [["--theme", "auto", "a.swim"], /--theme must be light or dark/],
    [["--scale", "0", "a.swim"], /--scale must be a number between 0 and 8/],
  ]) {
    it(`rejects ${args.slice(0, 2).join(" ")} with exit 2`, () => {
      const r = run(...args);
      assert.strictEqual(r.status, 2);
      assert.match(r.stderr, message);
    });
  }
});

describe("the folder the tools write to", () => {
  it("keeps an absolute path absolute and takes a relative one from the base", async () => {
    const { outputDir, shownPath } = await import("../tools/browser.mjs");
    const base = fileURLToPath(new URL("..", import.meta.url));
    const abs = fileURLToPath(new URL("file:///scratch/visual"));
    assert.strictEqual(outputDir(base, abs), abs);
    assert.strictEqual(outputDir(base, "test-output/visual"), `${base}test-output/visual`.replace(/\/\//g, "/"));
    assert.strictEqual(shownPath(base, `${base}test-output/visual/index.html`), "test-output/visual/index.html");
    assert.strictEqual(shownPath(base, "/scratch/visual/index.html"), "/scratch/visual/index.html");
  });
});
