/**
 * The parts of the tool and who may use whom (DD-138): the imports between
 * the files of src/ held to the table in parts.json, and the table in the
 * architecture document held to the same data.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";

const src = new URL("../src/", import.meta.url);
const { parts, exceptions } = JSON.parse(readFileSync(new URL("parts.json", import.meta.url), "utf8"));
const files = readdirSync(src).filter((file) => file.endsWith(".ts")).sort();
/** The parts that every part may use */
const FOR_ALL = ["forms", "plain helpers"];
const partOf = new Map(parts.flatMap((part) => part.files.map((file) => [file, part])));

/**
 * The files of src/ that a source imports, one entry for each statement:
 * `import`, `import type`, `import "..."`, `export ... from`, and `import()`
 * as a call or in a type.
 */
function importsOf(code) {
  const statement = /^(?:import|export)\b(?:[\w$\s,*]|\{[^}]*\})*?["']\.\/([\w-]+)\.js["']/gm;
  const call = /^(?!\s*(?:\*|\/\/|\/\*)).*?\bimport\(\s*["']\.\/([\w-]+)\.js["']/gm;
  return [...code.matchAll(statement), ...code.matchAll(call)].map((m) => `${m[1]}.ts`);
}

/** Whether the table lets one file use another */
function allowed(from, to) {
  const [mine, theirs] = [partOf.get(from), partOf.get(to)];
  return mine === theirs || FOR_ALL.includes(theirs.part) || mine.uses.includes(theirs.part);
}

/** The imports that the table does not allow: "from → to" with their number */
const against = new Map();
for (const from of files) {
  for (const to of importsOf(readFileSync(new URL(from, src), "utf8"))) {
    if (!partOf.has(from) || !partOf.has(to) || allowed(from, to)) continue;
    against.set(`${from} → ${to}`, (against.get(`${from} → ${to}`) ?? 0) + 1);
  }
}

describe("the parts and who may use whom (DD-138)", () => {
  it("finds every kind of import", () => {
    const code = [
      'import { a } from "./one.js";',
      "import {\n  type b,\n  c as d,\n} from \"./two.js\";",
      'import type { E } from "./three.js";',
      'import * as f from "./four.js";',
      'export { g } from "./five.js";',
      'export * from "./six.js";',
      'export type { H } from "./seven.js";',
      'import "./eight.js";',
      'const i = await import("./nine.js");',
      'let j: import("./ten.js").J;',
      ' * import { k } from "./no.js"; import("./no.js")',
      '// import { k } from "./no.js"',
      'export const l = "./no.js";',
      'import { m } from "node:fs";',
    ].join("\n");
    assert.deepStrictEqual(importsOf(code), ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].map((name) => `${name}.ts`));
  });

  it("has a table that names only its own parts, each once", () => {
    const names = parts.map((part) => part.part);
    assert.strictEqual(new Set(names).size, names.length);
    for (const { part, uses } of parts) {
      for (const used of uses) assert.ok(names.includes(used) && used !== part && !FOR_ALL.includes(used), `${part} uses ${used}`);
    }
  });

  it("puts every file of src/ into exactly one part", () => {
    assert.deepStrictEqual(parts.flatMap((part) => part.files).sort(), files, "test/parts.json: a new file goes into the part it belongs to, a file that is gone leaves");
  });

  it("lets a file use only what the table allows its part", () => {
    const listed = new Map(exceptions.map(({ from, to, imports }) => [`${from} → ${to}`, imports]));
    const wrong = [...against].filter(([pair, count]) => count > (listed.get(pair) ?? 0)).map(([pair]) => {
      const [from, to] = pair.split(" → ");
      return `${pair}: ${partOf.get(from).part} may not use ${partOf.get(to).part}`;
    });
    assert.deepStrictEqual(wrong, [], "move what is needed to a part that may be used, or pass it in as data (DD-138)");
  });

  it("lists no exception that is gone: the list only gets shorter", () => {
    const pairs = exceptions.map(({ from, to }) => `${from} → ${to}`);
    assert.strictEqual(new Set(pairs).size, pairs.length, "each pair of files once");
    for (const { from, to, imports, until } of exceptions) {
      const left = against.get(`${from} → ${to}`) ?? 0;
      assert.ok(left > 0, `${from} → ${to} is no exception any more: delete it from test/parts.json`);
      assert.ok(left >= imports, `${from} → ${to} has ${left} imports left: write ${left} in place of ${imports} in test/parts.json`);
      assert.ok(until.length > 0, `${from} → ${to} says what has to move`);
    }
  });

  it("has the numbers that DD-138 gives of what is left", () => {
    const text = readFileSync(new URL("../docs/decisions/DD-138-the-parts-and-who-may-use-whom.md", import.meta.url), "utf8");
    // Only what goes against the table is counted: the number of all imports changes with every file that is added
    const left = [...against.values()].reduce((sum, count) => sum + count, 0);
    assert.ok(text.includes(`${left} imports go against the table (${against.size} pairs of files)`), `${left} imports, ${against.size} pairs of files`);
  });

  it("is the table of docs/ARCHITECTURE.md", () => {
    const text = readFileSync(new URL("../docs/ARCHITECTURE.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const section = text.split("\n## ").find((s) => s.startsWith("Parts and who may use whom"));
    assert.ok(section, "the section on the parts");
    const rows = section.split("\n").filter((line) => line.startsWith("|")).slice(2);
    const expected = parts.map(({ part, does, uses, files }) => `| ${part} | ${does} | ${uses.join(", ") || "nothing"} | ${files.map((file) => `\`${file}\``).join(", ") || "none yet"} |`);
    assert.deepStrictEqual(rows, expected);
  });
});
