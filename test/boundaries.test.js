/**
 * Module boundaries: the core stays environment-agnostic. Only
 * the CLI may use Node APIs, and only the browser helper may use the DOM.
 * The stages of the layout and the parts of the router use only the ones
 * before them (DD-071). And the repository's root holds only its known
 * files.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";

const src = new URL("../src/", import.meta.url);
const NODE_ONLY = new Set(["cli.ts"]);
const BROWSER_ONLY = new Set(["interactive.ts"]);

describe("module boundaries", () => {
  for (const file of readdirSync(src).filter((f) => f.endsWith(".ts"))) {
    const code = readFileSync(new URL(file, src), "utf8")
      // Ignore comments, where these words may appear in prose
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    if (!NODE_ONLY.has(file)) {
      it(`${file} uses no Node APIs`, () => {
        assert.doesNotMatch(code, /from "node:|require\(|\bprocess\.|\bBuffer\b|__dirname/);
      });
    }
    if (!BROWSER_ONLY.has(file)) {
      it(`${file} uses no DOM globals`, () => {
        assert.doesNotMatch(code, /\b(document|window|navigator|localStorage)\s*\./);
      });
    }
    it(`${file} is not imported by the core unless it is core`, () => {
      for (const special of [...NODE_ONLY, ...BROWSER_ONLY]) {
        if (file === special) continue;
        const js = special.replace(".ts", ".js");
        // index.ts must not pull in the CLI or the browser helper
        assert.ok(!code.includes(`"./${js}"`), `${file} imports ${js}`);
      }
    });
  }
});

describe("the layout and the router in parts (DD-071)", () => {
  /** The modules a file imports, type-only imports included: the order is about reading, not about running */
  const importsOf = (file) => [...readFileSync(new URL(file, src), "utf8").matchAll(/^(?:import|export)[^;]*?from "\.\/([a-z-]+)\.js";/gms)].map((m) => `${m[1]}.ts`);
  const chains = [
    ["metrics.ts", "packing.ts", "ranks.ts", "placement.ts", "layout.ts"],
    ["routegrid.ts", "routesearch.ts", "routemend.ts", "router.ts"],
  ];

  for (const chain of chains) {
    it(`${chain.join(" → ")}: each uses only the ones before it`, () => {
      chain.forEach((file, i) => {
        const later = importsOf(file).filter((other) => chain.indexOf(other) > i);
        assert.deepStrictEqual(later, [], `${file} imports ${later.join(", ")}`);
        // and each is used by one after it, so the chain names no module that fell out of use
        if (i < chain.length - 1) assert.ok(chain.slice(i + 1).some((after) => importsOf(after).includes(file)), `nothing after ${file} imports it`);
      });
    });
  }

  it("keeps the router apart from the layout's stages: it gets positions and gives routes", () => {
    for (const file of ["routegrid.ts", "routesearch.ts", "routemend.ts", "router.ts"]) {
      const stages = importsOf(file).filter((other) => chains[0].includes(other) || other === "labels.ts");
      assert.deepStrictEqual(stages, [], `${file} imports ${stages.join(", ")}`);
    }
  });

  it("leaves the entry points where the package and the tests import them", async () => {
    const layout = await import("../dist/layout.js");
    const router = await import("../dist/router.js");
    assert.deepStrictEqual(Object.keys(layout).sort(), ["layout", "layoutWithEffort"]);
    assert.deepStrictEqual(Object.keys(router).sort(), ["isWorkLimitError", "routeEdges"]);
  });

  it("holds no module of more than 800 lines among them", () => {
    for (const file of chains.flat()) {
      const lines = readFileSync(new URL(file, src), "utf8").split("\n").length;
      assert.ok(lines <= 800, `${file} has ${lines} lines: move a part out before it becomes what layout.ts was`);
    }
  });
});

describe("the analyses of a parsed diagram (DD-088)", () => {
  /** The modules a file imports, type-only imports included */
  const importsOf = (file) => [...readFileSync(new URL(file, src), "utf8").matchAll(/^(?:import|export)[^;]*?from "\.\/([a-z-]+)\.js";/gms)].map((m) => `${m[1]}.ts`);

  it("read the parse result: the scenarios use no stage of the layout but the numbers of the steps, no router, and no renderer", () => {
    assert.deepStrictEqual(importsOf("scenarios.ts").sort(), ["accessibility.ts", "metrics.ts", "options.ts", "types.ts"]);
    assert.match(readFileSync(new URL("scenarios.ts", src), "utf8"), /^import \{ stepNumbers \} from "\.\/metrics\.js";$/m);
    assert.match(readFileSync(new URL("scenarios.ts", src), "utf8"), /^import type \{ Locale \} from "\.\/accessibility\.js";$/m);
  });

  it("read the parse result: the policy checks read a way as the scenarios do, and a step's name as the parser does (DD-089)", () => {
    assert.deepStrictEqual(importsOf("policy.ts").sort(), ["accessibility.ts", "options.ts", "parser.ts", "scenarios.ts", "types.ts"]);
    const text = readFileSync(new URL("policy.ts", src), "utf8");
    assert.match(text, /^import \{ waysOut \} from "\.\/scenarios\.js";$/m);
    assert.match(text, /^import \{ parseNodeLabel \} from "\.\/parser\.js";$/m);
    assert.match(text, /^import type \{ Locale \} from "\.\/accessibility\.js";$/m);
  });
});

describe("the difference of two versions (DD-090)", () => {
  /** The modules a file imports, type-only imports included */
  const importsOf = (file) => [...readFileSync(new URL(file, src), "utf8").matchAll(/^(?:import|export)[^;]*?from "\.\/([a-z-]+)\.js";/gms)].map((m) => `${m[1]}.ts`);

  it("reads both versions with the parser and draws their union with the layout and the renderer, which know nothing of it", () => {
    assert.deepStrictEqual([...new Set(importsOf("diff.ts"))].sort(), ["accessibility.ts", "layout.ts", "options.ts", "parser.ts", "renderer.ts", "types.ts"]);
    assert.match(readFileSync(new URL("diff.ts", src), "utf8"), /^import type \{ Locale \} from "\.\/accessibility\.js";$/m);
    for (const file of readdirSync(src).filter((f) => f.endsWith(".ts") && !["diff.ts", "index.ts", "cli.ts"].includes(f))) {
      assert.ok(!importsOf(file).includes("diff.ts"), `${file} imports diff.ts`);
    }
  });
});

describe("the checks of option values (DD-108)", () => {
  it("know the options only by their types, so that every module can use them", () => {
    const text = readFileSync(new URL("options.ts", src), "utf8");
    const imports = [...text.matchAll(/^import[^;]*?from "\.\/([a-z-]+)\.js";/gms)].map((m) => m[0]);
    assert.ok(imports.length > 0 && imports.every((line) => line.startsWith("import type ")), imports.join("\n"));
  });
});

describe("the repository's root", () => {
  // A drawing or a note written there while trying something is committed
  // with the next "git add"
  const root = new URL("../", import.meta.url);
  it("holds no files but the known ones", { skip: !existsSync(new URL(".git", root)) }, () => {
    const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter((file) => file !== "" && !file.includes("/"));
    // Files that .gitattributes keeps out of the archive (export-ignore) are known where they exist (a folder is no root file)
    const attributes = existsSync(new URL(".gitattributes", root)) ? readFileSync(new URL(".gitattributes", root), "utf8") : "";
    const kept = [...attributes.matchAll(/^\/?([^\s/#]+)\s.*\bexport-ignore\b/gm)].map((m) => m[1]).filter((file) => existsSync(new URL(file, root)) && statSync(new URL(file, root)).isFile());
    const known = [...new Set([".gitattributes", ".gitignore", "CHANGELOG.md", "CONTRIBUTING.md", "LICENSE", "README.md", "SECURITY.md", "package-lock.json", "package.json", "tsconfig.json", ...kept])].sort();
    // Every known file must be there, .gitattributes where it is committed
    assert.deepStrictEqual(tracked.sort(), known.filter((file) => file !== ".gitattributes" || tracked.includes(file)));
  });
});
