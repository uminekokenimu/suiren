/**
 * Compiles test/types/consumer.mts against the built declarations, so the
 * public types keep working for TypeScript users (the plugins' structural
 * types must stay assignable to markdown-it's and unified's).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { prepareExtension } from "../vscode/prepare.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

describe("public types", () => {
  // skipLibCheck: @types/markdown-it's CommonJS entry has errors of its own;
  // the library's declarations are checked when they are built
  it("compile in a strict TypeScript project", () => {
    const tsc = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));
    // --ignoreConfig: the files are named here, so the project's tsconfig.json does not apply
    const args = ["--ignoreConfig", "--noEmit", "--strict", "--module", "nodenext", "--moduleResolution", "nodenext", "--target", "es2022", "--skipLibCheck", "test/types/consumer.mts"];
    let output = "";
    try {
      execFileSync(process.execPath, [tsc, ...args], { cwd: root, encoding: "utf8" });
    } catch (e) {
      output = `${e.stdout}${e.stderr}`;
    }
    assert.strictEqual(output, "");
  });
});

describe("the VS Code extension's use of the editor's API (DD-070)", () => {
  const manifest = JSON.parse(readFileSync(new URL("../vscode/package.json", import.meta.url), "utf8"));
  const types = JSON.parse(readFileSync(new URL("../node_modules/@types/vscode/package.json", import.meta.url), "utf8"));

  // Nobody runs the extension in a real VS Code in these tests: what it calls
  // is checked against the declarations of the oldest version it supports
  it("is checked against the API of the oldest VS Code the extension supports", () => {
    const oldest = /^\^(\d+\.\d+)\.0$/.exec(manifest.engines.vscode)?.[1];
    assert.ok(oldest, `engines.vscode is ^x.y.0: ${manifest.engines.vscode}`);
    assert.strictEqual(types.version.replace(/\.\d+$/, ""), oldest, "@types/vscode is the version of engines.vscode: a newer one would let through calls that the oldest VS Code lacks");
    const root_ = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    assert.match(root_.devDependencies["@types/vscode"], /^\d/, "pinned: no range that an update would widen");
  });

  it("compiles: extension.cjs, the render worker, and swim.mjs", () => {
    prepareExtension();
    const tsc = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));
    // Not strict: the files are JavaScript with JSDoc; calls into the API are checked all the same
    const args = ["--ignoreConfig", "--noEmit", "--allowJs", "--checkJs", "--strict", "false", "--module", "nodenext", "--moduleResolution", "nodenext", "--target", "es2022", "--skipLibCheck", "--types", "vscode,node", "vscode/extension.cjs", "vscode/render-worker.cjs"];
    let output = "";
    try {
      execFileSync(process.execPath, [tsc, ...args], { cwd: root, encoding: "utf8" });
    } catch (e) {
      output = `${e.stdout}${e.stderr}`;
    }
    assert.strictEqual(output, "");
  });
});
