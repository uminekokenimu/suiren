/**
 * The lines of the example workflows (examples/markdown/update-diagrams.yml and
 * check-diagrams.yml), run with bash as GitHub runs them: people copy them into
 * repositories whose files lie anywhere, so they must not expect any one of them.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The `run:` line of the step "Render diagrams", with the local command in the place of the released one */
function renderLine() {
  const workflow = readFileSync(join(root, "examples/markdown/update-diagrams.yml"), "utf8");
  const line = /- name: Render diagrams\n\s+run: (.+)/.exec(workflow)?.[1];
  assert.ok(line, "the step has no run line");
  const released = /npx --yes \S+\.tgz/;
  assert.match(line, released);
  return line.replace(released, () => `'${process.execPath}' '${join(root, "dist/cli.js")}'`);
}

/** Runs the line in a new repository that holds these files, and expects an image beside each */
function renders(files) {
  const dir = mkdtempSync(join(tmpdir(), "suiren-workflow-"));
  try {
    const run = (command, args) => {
      const r = spawnSync(command, args, { cwd: dir, encoding: "utf8" });
      assert.strictEqual(r.status, 0, `${command} ${args.join(" ")}\n${r.stdout}${r.stderr}`);
    };
    for (const [k, file] of files.entries()) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), `# Page\n\n\`\`\`swimlane flow-${k}\nA = One\nA: x --> y\n\`\`\`\n`);
    }
    run("git", ["init", "-q"]);
    run("git", ["add", "-A"]);
    // -e as GitHub's default shell has it
    run("bash", ["-e", "-c", renderLine()]);
    for (const [k, file] of files.entries()) {
      const image = join(dirname(file), "diagrams", `flow-${k}.svg`);
      assert.ok(existsSync(join(dir, image)), `${image} is not written`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("the example workflow's render step", () => {
  it("renders a README alone", () => renders(["README.md"]));
  it("renders files in docs/ and in folders below", () => renders(["README.md", "docs/a.md", "docs/deep/b.md"]));
  it("renders a file whose name holds a space", () => renders(["README.md", "notes/how we work.md"]));
  it("ends well in a repository without a Markdown file", () => renders([]));
});

describe("the example workflow for pull requests", () => {
  const read = (name) => readFileSync(join(root, "examples/markdown", name), "utf8");
  const workflow = read("check-diagrams.yml");
  const mistakes = "Look for likely mistakes";
  const pictures = "Check that the pictures are up to date";

  /** The `run:` line of a named step */
  const line = (name) => {
    const found = workflow.split(`- name: ${name}\n        run: `)[1]?.split("\n")[0];
    assert.ok(found, `the step "${name}" has no run line`);
    return found;
  };

  /**
   * Runs lines in a new repository that holds these files (path to text), with
   * this package's command as `suiren`. Gives whether each line ends well.
   */
  function results(files, lines = [line(mistakes), line(pictures)], draw = ["markdown"]) {
    const dir = mkdtempSync(join(tmpdir(), "suiren-workflow-"));
    try {
      const repository = join(dir, "repository");
      const bin = join(dir, "bin");
      mkdirSync(repository);
      mkdirSync(bin);
      writeFileSync(join(bin, "suiren"), `#!/bin/sh\nexec '${process.execPath}' '${join(root, "dist/cli.js")}' "$@"\n`);
      chmodSync(join(bin, "suiren"), 0o755);
      const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
      const run = (command, args) => spawnSync(command, args, { cwd: repository, encoding: "utf8", env });
      const must = (command, args) => {
        const r = run(command, args);
        assert.strictEqual(r.status, 0, `${command} ${args.join(" ")}\n${r.stdout}${r.stderr}`);
        return r.stdout;
      };
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(repository, file)), { recursive: true });
        writeFileSync(join(repository, file), text);
      }
      const pages = Object.keys(files).filter((f) => f.endsWith(".md"));
      if (draw && pages.length > 0) must("suiren", [...draw, ...pages]);
      must("git", ["init", "-q"]);
      must("git", ["add", "-A"]);
      const before = must("git", ["status", "--porcelain"]);
      const ends = lines.map((l) => {
        const r = run("bash", ["-e", "-c", l]);
        // 2 of the command is wrong usage, which xargs hides behind its 123
        assert.doesNotMatch(r.stderr, /suiren.* --help'/, l);
        return r.status === 0;
      });
      assert.strictEqual(must("git", ["status", "--porcelain"]), before, "a check changed the files");
      return ends;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const good = "A = One\nA: x --> y\n";
  const warning = "A = One\nB = Nobody\nA: x --> y\n";
  const note = "A = One\nA: x --> <q?>\nA: <q?> --yes--> y\nA: <q?> --> z\n";
  const page = (source) => `# Page\n\n\`\`\`swimlane flow\n${source}\`\`\`\n`;

  it("ends well where nothing is wrong, whatever the files are called", () => {
    assert.deepStrictEqual(results({ "a b.swim": good, "docs/deep/how we work.md": page(good), "plain.md": "# Text\n" }), [true, true]);
  });

  it("ends well in a repository with nothing to check", () => {
    assert.deepStrictEqual(results({}), [true, true]);
    assert.deepStrictEqual(results({ "README.md": "# Text\n" }), [true, true]);
  });

  it("fails on a likely mistake in a .swim file and in a block, beside files in order", () => {
    assert.deepStrictEqual(results({ "a.swim": warning, "b.swim": good }), [false, true]);
    assert.deepStrictEqual(results({ "docs/a.md": page(warning), "z.md": page(good).replace("flow", "other") }), [false, true]);
  });

  it("fails on a picture that is missing or drawn with other options", () => {
    assert.deepStrictEqual(results({ "docs/a.md": page(good) }, undefined, null), [true, false]);
    assert.deepStrictEqual(results({ "docs/a.md": page(good) }, undefined, ["markdown", "--theme", "dark"]), [true, false]);
  });

  it("takes the changes that its comment names", () => {
    const comment = workflow.slice(0, workflow.indexOf("name:")).replace(/\n# /g, " ");
    for (const text of ['"check --strict"', '"--dir img"', '"--theme dark"']) assert.ok(comment.includes(text), text);
    const strict = line(mistakes).replace(/check$/, "check --strict");
    assert.deepStrictEqual(results({ "a.swim": note }, [line(mistakes), strict]), [true, false]);
    for (const options of [["--dir", "img"], ["--theme", "dark"]]) {
      const own = line(pictures).replace(/--check$/, `--check ${options.join(" ")}`);
      assert.deepStrictEqual(results({ "docs/a.md": page(good) }, [line(pictures), own], ["markdown", ...options]), [false, true]);
    }
  });

  it("asks for the right to read alone, and keeps no credentials", () => {
    assert.match(workflow, /^on: pull_request$/m);
    assert.deepStrictEqual(workflow.match(/^ *permissions:.*\n(?: +.*\n)*/gm), ["permissions:\n  contents: read\n"]);
    assert.match(workflow, /uses: actions\/checkout@\S+\n        with:\n          persist-credentials: false\n/);
    assert.doesNotMatch(workflow, /secrets\.|github\.token/);
  });

  it("has these steps and no others, with the actions and the Node.js of the other example", () => {
    const parts = (text) => text.match(/uses: .+|node-version: .+/g);
    assert.deepStrictEqual(parts(workflow), parts(read("update-diagrams.yml")));
    assert.deepStrictEqual([...workflow.matchAll(/- name: (.+)/g)].map((m) => m[1]), ["Install suiren", mistakes, pictures]);
    assert.strictEqual(workflow.match(/\brun:/g).length, 3);
  });
});
