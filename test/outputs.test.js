/**
 * Where the command line writes (DD-161): an output is written only inside
 * the folder where it is named, links on disk followed, and only over a
 * regular file. And the names that an image file cannot have (DD-162).
 */

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { syncMarkdownImages } from "../dist/index.js";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

const SWIM = "A = L\nA: (x) --> A: ((y))\n";
const DOC = "```swimlane flow\nA = L\nA: (x) --> A: ((y))\n```\n";
/** A file outside the working folder that no run may change */
const KEEP = "export KEEP=1\n";

/** The folder of a test, the working folder in it, and a folder beside that one */
let base;
let dir;
let outside;

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "suiren-outputs-")));
  dir = join(base, "work");
  outside = join(base, "outside");
  mkdirSync(join(dir, "diagrams"), { recursive: true });
  mkdirSync(outside);
  writeFileSync(join(outside, "profile"), KEEP);
  writeFileSync(join(dir, "README.md"), DOC);
  writeFileSync(join(dir, "r.swim"), SWIM);
  writeFileSync(join(dir, "a.swim"), SWIM);
});

afterEach(() => rmSync(base, { recursive: true, force: true }));

/** Runs the built program as a person does, in the working folder */
const program = (...args) => spawnSync("node", [cli, ...args], { cwd: dir, encoding: "utf8", timeout: 20000 });

/** Everything under the test's folder: a link by where it points, a folder, a pipe, a file by its bytes */
function snapshot() {
  return Object.fromEntries(
    readdirSync(base, { recursive: true }).sort().map((name) => {
      const stats = lstatSync(join(base, name));
      if (stats.isSymbolicLink()) return [name, `-> ${readlinkSync(join(base, name))}`];
      if (stats.isDirectory()) return [name, "/"];
      return [name, stats.isFile() ? readFileSync(join(base, name)).toString("base64") : "not a file"];
    })
  );
}

/** A run that must refuse one output: exit 2, the output and its real target named, and no byte changed anywhere */
function refuses(args, output, target, folder = dir) {
  const before = snapshot();
  for (const check of [false, true]) {
    // --check reads what a run would write: ids alone compares the text and never reads an output
    if (check && args[0] !== "markdown" && (args[0] === "ids" || args[0] === "diff")) continue;
    const r = program(...args, ...(check ? ["--check"] : []));
    const told = `${output}: a link on disk leads to ${target}, outside ${folder}; an output is written only inside the folder where it is named\n`;
    assert.deepStrictEqual([r.status, r.stderr, r.stdout], [2, `${told}${check ? "" : "Nothing was written.\n"}`, ""], `${args.join(" ")}${check ? " --check" : ""}`);
    assert.deepStrictEqual(snapshot(), before, args.join(" "));
  }
}

describe("an output is written only inside the folder where it is named (DD-161)", () => {
  it("refuses an image that is a link to a file outside the document's folder, and writes no other file of the run", () => {
    symlinkSync("../../outside/profile", join(dir, "diagrams", "flow.svg"));
    writeFileSync(join(dir, "other.md"), DOC.replace("flow", "other"));
    refuses(["markdown", "README.md"], "diagrams/flow.svg", join(outside, "profile"));
    // Neither the image of the other document nor a document
    refuses(["markdown", "other.md", "README.md"], "diagrams/flow.svg", join(outside, "profile"));
    assert.strictEqual(readFileSync(join(outside, "profile"), "utf8"), KEEP);
  });

  it("refuses an image in a folder that is a link to a folder outside", () => {
    rmSync(join(dir, "diagrams"), { recursive: true });
    symlinkSync("../outside", join(dir, "diagrams"));
    refuses(["markdown", "README.md"], "diagrams/flow.svg", join(outside, "flow.svg"));
    assert.deepStrictEqual(readdirSync(outside), ["profile"]);
  });

  it("follows a link to a link, and a link whose target is not there", () => {
    symlinkSync("hop.svg", join(dir, "diagrams", "flow.svg"));
    symlinkSync("../../outside/profile", join(dir, "diagrams", "hop.svg"));
    refuses(["markdown", "README.md"], "diagrams/flow.svg", join(outside, "profile"));
    // A link to nothing, outside: no file appears there
    rmSync(join(dir, "diagrams", "hop.svg"));
    symlinkSync("../../outside/new.svg", join(dir, "diagrams", "hop.svg"));
    refuses(["markdown", "README.md"], "diagrams/flow.svg", join(outside, "new.svg"));
    // A link to nothing through a folder that is not there either
    rmSync(join(dir, "diagrams", "hop.svg"));
    symlinkSync("../../outside/deep/er/new.svg", join(dir, "diagrams", "hop.svg"));
    refuses(["markdown", "README.md"], "diagrams/flow.svg", join(outside, "deep", "er", "new.svg"));
    // A link to nothing, inside: a real file takes its place, as before
    rmSync(join(dir, "diagrams", "hop.svg"));
    rmSync(join(dir, "diagrams", "flow.svg"));
    symlinkSync("later.svg", join(dir, "diagrams", "flow.svg"));
    const r = program("markdown", "README.md");
    assert.deepStrictEqual([r.status, r.stderr], [0, ""]);
    assert.ok(lstatSync(join(dir, "diagrams", "flow.svg")).isFile());
    assert.deepStrictEqual(readdirSync(join(dir, "diagrams")), ["flow.svg"]);
  });

  it("writes through a link that stays inside the folder, as before", () => {
    mkdirSync(join(dir, "kept"));
    writeFileSync(join(dir, "kept", "real.svg"), "old");
    symlinkSync("../kept/real.svg", join(dir, "diagrams", "flow.svg"));
    const r = program("markdown", "README.md");
    assert.deepStrictEqual([r.status, r.stderr, r.stdout], [0, "", "README.md: 1 diagram, updated diagrams/flow.svg, README.md\n"]);
    assert.match(readFileSync(join(dir, "kept", "real.svg"), "utf8"), /^<svg /);
    assert.ok(lstatSync(join(dir, "diagrams", "flow.svg")).isSymbolicLink());
    assert.strictEqual(program("markdown", "--check", "README.md").status, 0);
  });

  it("takes the folder above the document that --dir climbs to as the folder of its images", () => {
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, "docs", "a.md"), DOC);
    const r = program("markdown", "docs/a.md", "--dir", "../img");
    assert.deepStrictEqual([r.status, r.stderr], [0, ""]);
    assert.match(readFileSync(join(dir, "img", "flow.svg"), "utf8"), /^<svg /);
    // The image folder as a link out of that folder
    rmSync(join(dir, "img"), { recursive: true });
    writeFileSync(join(dir, "docs", "a.md"), DOC);
    symlinkSync("../outside", join(dir, "img"));
    refuses(["markdown", "docs/a.md", "--dir", "../img"], "img/flow.svg", join(outside, "flow.svg"));
  });

  it("refuses a document that is itself a link to a file outside its folder", () => {
    writeFileSync(join(outside, "doc.md"), DOC);
    symlinkSync("../outside/doc.md", join(dir, "doc.md"));
    refuses(["markdown", "doc.md"], "doc.md", join(outside, "doc.md"));
    refuses(["ids", "--write", "doc.md"], "doc.md", join(outside, "doc.md"));
  });

  it("holds for a render, with and without --out, for diff and for ids", () => {
    symlinkSync("../outside/profile", join(dir, "r.svg"));
    refuses(["r.swim"], "r.svg", join(outside, "profile"));
    // The drawing of another input of the run is not written either
    refuses(["a.swim", "r.swim"], "r.svg", join(outside, "profile"));
    refuses(["a.swim", "-o", "r.svg"], "r.svg", join(outside, "profile"));
    mkdirSync(join(dir, "out"));
    symlinkSync("../../outside/profile", join(dir, "out", "r.svg"));
    refuses(["a.swim", "r.swim", "-o", "out"], "out/r.svg", join(outside, "profile"), join(dir, "out"));
    refuses(["diff", "a.swim", "r.swim", "-o", "out/r.svg"], "out/r.svg", join(outside, "profile"), join(dir, "out"));
    writeFileSync(join(outside, "s.swim"), SWIM);
    symlinkSync("../outside/s.swim", join(dir, "s.swim"));
    refuses(["ids", "--write", "s.swim"], "s.swim", join(outside, "s.swim"));
    assert.strictEqual(readFileSync(join(outside, "profile"), "utf8"), KEEP);
  });

  it("takes a folder that the command line names through a link as the folder it names", () => {
    mkdirSync(join(outside, "src"));
    writeFileSync(join(outside, "src", "r.swim"), SWIM);
    symlinkSync("../outside/src", join(dir, "linked"));
    symlinkSync("../outside/src", join(dir, "drawings"));
    assert.deepStrictEqual([program("linked/r.swim").status, program("a.swim", "-o", "drawings").status], [0, 0]);
    assert.deepStrictEqual(readdirSync(join(outside, "src")), ["a.svg", "r.svg", "r.swim"]);
  });
});

describe("an output's place holds a regular file or nothing (DD-161)", () => {
  it("refuses a pipe at an image's place before it is read, under --check too", { skip: process.platform === "win32" }, () => {
    execFileSync("mkfifo", [join(dir, "diagrams", "flow.svg")]);
    const before = snapshot();
    for (const args of [["markdown", "--check", "README.md"], ["markdown", "README.md"]]) {
      const r = program(...args);
      assert.deepStrictEqual(
        [r.status, r.signal, r.stderr],
        [2, null, `diagrams/flow.svg: not a regular file (a device, a pipe, a socket); it is neither read nor replaced\n${args.includes("--check") ? "" : "Nothing was written.\n"}`],
        args.join(" ")
      );
      assert.deepStrictEqual(snapshot(), before);
    }
    // The same for a drawing, also when another diagram of the run has an error
    execFileSync("mkfifo", [join(dir, "r.svg")]);
    writeFileSync(join(dir, "bad.swim"), "A: x\n");
    for (const args of [["r.swim", "--check"], ["r.swim"], ["r.swim", "bad.swim"]]) {
      const r = program(...args);
      assert.deepStrictEqual([r.signal, r.status !== 0], [null, true], args.join(" "));
      assert.ok(lstatSync(join(dir, "r.svg")).isFIFO());
    }
  });

  it("refuses a link to a device without reading it", { skip: process.platform === "win32" }, () => {
    symlinkSync("/dev/zero", join(dir, "diagrams", "flow.svg"));
    for (const args of [["markdown", "--check", "README.md"], ["markdown", "README.md"]]) {
      const r = program(...args);
      assert.deepStrictEqual([r.status, r.signal], [2, null], args.join(" "));
      assert.match(r.stderr, /^diagrams\/flow\.svg: a link on disk leads to \/dev\/zero, outside /);
    }
  });
});

describe("a block named like a device of Windows gets the name of an unnamed block (DD-162)", () => {
  const block = (name) => `\`\`\`swimlane ${name}\nA = L\nA: x\n\`\`\`\n\n`;
  const DEVICES = ["CON", "con", "Nul", "PRN", "aux", "COM1", "com9", "LPT1", "lpt9"];
  const ORDINARY = ["console", "null", "com0", "COM10", "lpt", "con-1", "aux_"];

  it("in the image sync", () => {
    const markdown = [...DEVICES, ...ORDINARY].map(block).join("");
    const result = syncMarkdownImages(markdown, { namePrefix: "names" });
    assert.deepStrictEqual(result.errors, []);
    assert.deepStrictEqual(
      result.images.map((image) => image.path),
      [...DEVICES.map((_, k) => `diagrams/names-${k + 1}.svg`), ...ORDINARY.map((name) => `diagrams/${name}.svg`)]
    );
  });

  it("on the command line", () => {
    writeFileSync(join(dir, "names.md"), `${block("NUL")}${block("flow")}`);
    const r = program("markdown", "names.md");
    assert.deepStrictEqual([r.status, r.stdout], [0, "names.md: 2 diagrams, updated diagrams/names-1.svg, diagrams/flow.svg, names.md\n"]);
    assert.deepStrictEqual(readdirSync(join(dir, "diagrams")), ["flow.svg", "names-1.svg"]);
  });
});
