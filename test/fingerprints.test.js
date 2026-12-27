/**
 * The drawings of seeded random diagrams, byte for byte (DD-091): a faster
 * router has to draw the same. The heavy tier holds some hundreds more; see
 * fingerprints.js for how to write them again after a change that is meant
 * to alter drawings.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { render } from "../dist/index.js";
import { checkFingerprints } from "./fingerprints.js";

describe("fingerprints of drawings (DD-091)", () => {
  it("draws a few dozen seeded diagrams byte for byte as stored", () => {
    const compared = checkFingerprints(render, "fast", new URL("fingerprints.json", import.meta.url));
    assert.ok(process.env.SUIREN_UPDATE_FINGERPRINTS || compared === 28, `${compared} drawings`);
  });
});

describe("writing the fingerprints again", () => {
  it("is refused where the environment says CI, which must compare", () => {
    const kept = { CI: process.env.CI, SUIREN_UPDATE_FINGERPRINTS: process.env.SUIREN_UPDATE_FINGERPRINTS };
    const file = pathToFileURL(join(tmpdir(), `suiren-fingerprints-${process.pid}.json`));
    Object.assign(process.env, { CI: "true", SUIREN_UPDATE_FINGERPRINTS: "1" });
    try {
      assert.throws(() => checkFingerprints(() => "", "fast", file), /not written in CI/);
      assert.ok(!existsSync(file), "nothing was written");
    } finally {
      for (const [name, value] of Object.entries(kept)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      rmSync(file, { force: true });
    }
  });
});
