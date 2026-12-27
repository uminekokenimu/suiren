/**
 * The package as others install it (DD-105): the tarball that `npm pack`
 * makes is unpacked into a project of its own, outside the repository, and
 * loaded there the ways a user loads it: `import` and `require` of every
 * entry of `exports`, and TypeScript's types under `node16`, `nodenext` and
 * `bundler` resolution. Its files name no source map that it lacks, and
 * `"sideEffects": false` is true: every module an entry reaches only defines
 * things when it is imported. The package is packed once for all of these,
 * from a copy of the tree (test/pack.js).
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { distStamp, packTree } from "./pack.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const tsc = join(root, "node_modules/typescript/bin/tsc");

/** The entries of the library and what each one exports: a new entry is added here and to the guide */
const ENTRIES = { suiren: "render", "suiren/interactive": "attachInteractions", "suiren/markdown-it": "markdownItSuiren", "suiren/remark": "remarkSuiren" };

let work;
/** The consumer project, with the unpacked package as node_modules/suiren */
let consumer;
/** The unpacked package */
let installed;
/** The paths of the files in the package */
let files;
/** The package's package.json as packed */
let manifest;
/** dist/ of the tree before and after packing */
let stamps;

before(() => {
  const stamp = distStamp();
  work = mkdtempSync(join(tmpdir(), "suiren-package-"));
  // From a copy of the tree: a pack here would build dist/ while other test files read it
  const packed = packTree(work);
  files = packed.files;
  stamps = [stamp, distStamp()];
  consumer = join(work, "consumer");
  mkdirSync(join(consumer, "node_modules"), { recursive: true });
  execFileSync("tar", ["-xzf", join(work, packed.filename), "-C", join(consumer, "node_modules")]);
  installed = join(consumer, "node_modules/suiren");
  renameSync(join(consumer, "node_modules/package"), installed);
  manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
  // A project without "type": its .js files are CommonJS, as in most older projects
  writeFileSync(join(consumer, "package.json"), `${JSON.stringify({ name: "consumer", private: true }, null, 2)}\n`);
});

after(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

/** Runs Node.js in the consumer project */
function node(file, source) {
  writeFileSync(join(consumer, file), source);
  const run = spawnSync(process.execPath, [file], { cwd: consumer, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "", NODE_V8_COVERAGE: "" } });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

/** Compiles files of the consumer project with TypeScript; the messages, empty when it compiles */
function typecheck(names, ...options) {
  // DOM: the browser helper's types name elements. No @types/node: the types must not need it
  const args = ["--ignoreConfig", "--noEmit", "--strict", "--target", "es2022", "--lib", "es2022,dom", "--types", "", ...options, ...names];
  try {
    execFileSync(process.execPath, [tsc, ...args], { cwd: consumer, encoding: "utf8" });
    return "";
  } catch (e) {
    return `${e.stdout}${e.stderr}`;
  }
}

describe("packing the package (DD-105)", () => {
  it("writes nothing into dist/ of the tree, which other test files read meanwhile", () => {
    assert.strictEqual(stamps[1], stamps[0]);
  });
});

describe("the packed package: exports (DD-105)", () => {
  it("has each entry with its types first and a default condition, and its package.json", () => {
    const subpaths = Object.keys(manifest.exports);
    assert.deepStrictEqual(subpaths.filter((p) => p !== "./package.json"), Object.keys(ENTRIES).map((s) => s.replace(/^suiren/, ".")));
    assert.strictEqual(manifest.exports["./package.json"], "./package.json");
    for (const subpath of subpaths.filter((p) => p !== "./package.json")) {
      const entry = manifest.exports[subpath];
      // "types" first, so that TypeScript finds it under any condition; "default" for import and require alike
      assert.deepStrictEqual(Object.keys(entry), ["types", "default"], subpath);
      assert.ok(files.includes(entry.default.slice(2)) && files.includes(entry.types.slice(2)), `${subpath}: its files are in the package`);
    }
    assert.ok(files.includes(manifest.main) && files.includes(manifest.types), "main and types, for tools that do not read exports");
  });

  it("loads every entry with import and with require, as the same module, without a warning", () => {
    const run = node(
      "load.cjs",
      `const entries = ${JSON.stringify(ENTRIES)};
(async () => {
  const out = {};
  for (const [name, member] of Object.entries(entries)) {
    const required = require(name);
    const imported = await import(name);
    // A module with a default export comes to require with __esModule beside its exports (Node.js's interop)
    const names = Object.keys(required).filter((key) => key !== "__esModule");
    out[name] = { same: required[member] === imported[member], member: typeof required[member], keys: names.join() === Object.keys(imported).join() };
  }
  out.manifest = require("suiren/package.json").name;
  out.resolved = require.resolve("suiren/package.json") === require("path").join(__dirname, "node_modules/suiren/package.json");
  out.json = (await import("suiren/package.json", { with: { type: "json" } })).default.name;
  console.log(JSON.stringify(out));
})();
`,
    );
    assert.strictEqual(run.stderr, "", "no error and no warning");
    const out = JSON.parse(run.stdout);
    for (const name of Object.keys(ENTRIES)) assert.deepStrictEqual(out[name], { same: true, member: "function", keys: true }, name);
    assert.deepStrictEqual([out.manifest, out.resolved, out.json], ["suiren", true, "suiren"]);
  });

  it("gives the default exports of the plugins to require too", () => {
    const run = node("plugins.cjs", `console.log(require("suiren/markdown-it").default === require("suiren/markdown-it").markdownItSuiren, require("suiren/remark").default === require("suiren/remark").remarkSuiren);\n`);
    assert.strictEqual(run.stdout.trim(), "true true", run.stderr);
  });

  describe("its types", () => {
    const uses = `const svg: string = render("A = Alpha\\nA: Go");
const detach: () => void = attachInteractions(null as unknown as Element, {});
const plugin: typeof markdownItSuiren = defaultPlugin;
const transformer: typeof remarkSuiren = remarkDefault;
export { svg, detach, plugin, transformer };
`;
    const esm = `import { render } from "suiren";
import { attachInteractions } from "suiren/interactive";
import defaultPlugin, { markdownItSuiren } from "suiren/markdown-it";
import remarkDefault, { remarkSuiren } from "suiren/remark";
${uses}`;
    const cjs = `import suiren = require("suiren");
import interactive = require("suiren/interactive");
import markdownIt = require("suiren/markdown-it");
import remark = require("suiren/remark");
const { render } = suiren;
const { attachInteractions } = interactive;
const { markdownItSuiren, default: defaultPlugin } = markdownIt;
const { remarkSuiren, default: remarkDefault } = remark;
${uses}`;

    before(() => {
      writeFileSync(join(consumer, "esm.mts"), esm);
      writeFileSync(join(consumer, "cjs.cts"), cjs);
      writeFileSync(join(consumer, "bundled.ts"), esm);
    });

    it("are found by import and by require under nodenext resolution", () => {
      assert.strictEqual(typecheck(["esm.mts", "cjs.cts"], "--module", "nodenext", "--moduleResolution", "nodenext"), "");
    });

    it("are found by import under node16 resolution; require is refused there, as by Node.js before 22.12", () => {
      // One run for both: the errors are those of the four requires, and none is in esm.mts
      const output = typecheck(["esm.mts", "cjs.cts"], "--module", "node16", "--moduleResolution", "node16");
      const errors = [...output.matchAll(/^(\S+)\((\d+),\d+\): error (TS\d+)/gm)].map((m) => `${m[1]}:${m[2]} ${m[3]}`);
      assert.deepStrictEqual(errors, [1, 2, 3, 4].map((line) => `cjs.cts:${line} TS1471`), output);
    });

    it("are found under bundler resolution", () => {
      assert.strictEqual(typecheck(["bundled.ts"], "--module", "esnext", "--moduleResolution", "bundler"), "");
    });
  });
});

describe("the packed package: source maps (DD-105)", () => {
  it("names no source map that it does not hold", () => {
    const dangling = [];
    for (const file of files.filter((f) => /\.(js|d\.ts)$/.test(f))) {
      for (const m of readFileSync(join(installed, file), "utf8").matchAll(/^\/\/# sourceMappingURL=(\S+)/gm)) {
        const map = join(file, "..", m[1]).replaceAll("\\", "/");
        if (!files.includes(map)) dangling.push(`${file} -> ${m[1]}`);
      }
    }
    assert.deepStrictEqual(dangling, [], "built by `npm run dev`? `npm run build` builds without maps");
  });

  it("holds no source maps: the readable dist/ is what a debugger shows", () => {
    assert.deepStrictEqual(files.filter((f) => f.endsWith(".map")), []);
  });
});

describe("the packed package: sideEffects (DD-105)", () => {
  /** The modules of the library: every module but the command line */
  const modules = () => files.filter((f) => f.startsWith("dist/") && f.endsWith(".js") && f !== "dist/cli.js");

  before(() => {
    // Imports modules, given as URLs, one after the other. Every global a module could
    // act through is watched; the built-ins are compared before and after
    const runner = `// Taken before the watch begins: the runner itself reads process
const [urls, write] = [JSON.parse(process.argv[2]), process.stdout.write.bind(process.stdout)];
const watched = ["window", "document", "self", "navigator", "location", "addEventListener", "removeEventListener", "dispatchEvent",
  "setTimeout", "setInterval", "setImmediate", "queueMicrotask", "requestAnimationFrame", "requestIdleCallback", "fetch", "XMLHttpRequest",
  "WebSocket", "Worker", "BroadcastChannel", "localStorage", "sessionStorage", "indexedDB", "customElements", "MutationObserver",
  "ResizeObserver", "IntersectionObserver", "matchMedia", "getComputedStyle", "console", "process", "Buffer", "global", "performance",
  "crypto", "structuredClone", "Deno", "Bun"];
const touched = [];
let current = "(start)";
for (const name of watched) {
  const had = Object.getOwnPropertyDescriptor(globalThis, name);
  const read = () => (had ? ("value" in had ? had.value : had.get.call(globalThis)) : undefined);
  Object.defineProperty(globalThis, name, { configurable: true, enumerable: had ? had.enumerable : false, get() { touched.push(current + ": " + name); return read(); }, set() { touched.push(current + ": " + name + " ="); } });
}
const builtins = { globalThis, Object, Array, String, Number, Boolean, Function, RegExp, Map, Set, WeakMap, WeakSet, Promise, Error, TypeError, Symbol, Date, JSON, Math, Reflect, Intl, BigInt };
function snapshot() {
  const out = new Map();
  for (const [name, object] of Object.entries(builtins)) {
    for (const [part, target] of [[name, object], [name + ".prototype", object.prototype]]) {
      if (!target || (typeof target !== "object" && typeof target !== "function")) continue;
      for (const key of Reflect.ownKeys(target)) {
        const d = Object.getOwnPropertyDescriptor(target, key);
        out.set(part + "." + String(key), [d.value, d.get, d.set, d.writable, d.enumerable, d.configurable]);
      }
    }
  }
  return out;
}
const before = snapshot();
for (const url of urls) {
  current = url.slice(url.lastIndexOf("/") + 1);
  await import(url);
}
current = "(end)";
const after = snapshot();
const changed = [...new Set([...before.keys(), ...after.keys()])].filter((key) => {
  const [a, b] = [before.get(key), after.get(key)];
  return !a || !b || a.some((v, i) => !Object.is(v, b[i]));
});
write(JSON.stringify({ touched, changed }));
`;
    writeFileSync(join(consumer, "effects.mjs"), runner);
  });

  it("says that importing its modules has no effect", () => {
    assert.strictEqual(manifest.sideEffects, false);
  });

  it("reaches every module from its entries but the command line, its words, and the forms that are types alone, and the command line from none", () => {
    const reached = new Set();
    const queue = Object.values(manifest.exports).filter((e) => typeof e === "object").map((e) => e.default.slice(2));
    while (queue.length > 0) {
      const file = queue.pop();
      if (reached.has(file)) continue;
      reached.add(file);
      const text = readFileSync(join(installed, file), "utf8");
      assert.doesNotMatch(text, /\bimport\s*\(/, `${file}: no import() whose target this walk would miss`);
      for (const m of text.matchAll(/^(?:import|export)\b[^;]*?\bfrom\s+"(\.\/[^"]+)"/gm)) queue.push(join(file, "..", m[1]).replaceAll("\\", "/"));
      for (const m of text.matchAll(/^import\s+"([^"]+)"/gm)) assert.fail(`${file} imports ${m[1]} for its effect`);
    }
    assert.ok(!reached.has("dist/cli.js"), "the command line has effects: no entry may reach it");
    // No entry needs these: the forms are types alone, and the words of the command line are its own.
    // Together with what is reached they are all modules, so one that comes into use has to leave this list
    const apart = ["dist/cliwords.js", "dist/forms.js"];
    assert.deepStrictEqual([...reached, ...apart].sort(), modules().sort());
  });

  it("has modules whose top-level statements only declare things", () => {
    // Every line at the left margin begins a declaration, closes one, is a comment,
    // or continues a template literal of a declaration (the renderer's markup).
    // A call, an assignment, or a branch at the top level begins otherwise
    const allowed = /^(?:$|(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let)\s|export\s*(?:\{|\*|default\s+[A-Za-z_$][\w$]*;$)|import\s|[}\])]|\/\/|\/\*|\*|\$\{|`)/;
    for (const line of ["render();", "window.suiren = render;", "if (typeof document !== \"undefined\") {", "Array.prototype.last = last;", "export default render();"]) {
      assert.doesNotMatch(line, allowed, "the rule would see it");
    }
    const wrong = [];
    for (const file of modules()) {
      readFileSync(join(installed, file), "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (!/^\s/.test(line) && !allowed.test(line)) wrong.push(`${file}:${i + 1}: ${line.slice(0, 80)}`);
        });
    }
    assert.deepStrictEqual(wrong, []);
  });

  it("has modules that touch no global and change no built-in object when imported", () => {
    const urls = modules().map((file) => pathToFileURL(join(installed, file)).href);
    // A module that imports nothing first: what the loader itself touches would show there
    const empty = join(consumer, "empty.mjs");
    writeFileSync(empty, "export const nothing = 0;\n");
    const run = spawnSync(process.execPath, ["effects.mjs", JSON.stringify([pathToFileURL(empty).href, ...urls])], { cwd: consumer, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "", NODE_V8_COVERAGE: "" } });
    assert.strictEqual(run.status, 0, run.stderr);
    const { touched, changed } = JSON.parse(run.stdout);
    assert.deepStrictEqual(touched, []);
    assert.deepStrictEqual(changed, []);
    assert.ok(urls.length >= 20, `${urls.length} modules`);
  });

  it("would see a module that acts when imported", () => {
    // The check above is no check if it cannot fail: two modules that act, one through a global
    // read under typeof (as a browser helper that waits for the page might), one on a built-in
    const acting = join(consumer, "acting.mjs");
    const patching = join(consumer, "patching.mjs");
    writeFileSync(acting, `if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", () => {});\nexport const x = 1;\n`);
    writeFileSync(patching, `Array.prototype.last = function () { return this[this.length - 1]; };\nexport const y = 1;\n`);
    const run = spawnSync(process.execPath, ["effects.mjs", JSON.stringify([pathToFileURL(acting).href, pathToFileURL(patching).href])], { cwd: consumer, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "", NODE_V8_COVERAGE: "" } });
    const { touched, changed } = JSON.parse(run.stdout);
    assert.deepStrictEqual(touched, ["acting.mjs: document"]);
    assert.deepStrictEqual(changed, ["Array.prototype.last"]);
  });
});
