/**
 * The line of the example workflow (examples/markdown/update-diagrams.yml),
 * run with bash as GitHub runs it: people copy it into repositories whose
 * Markdown files lie anywhere, so it must not expect any one of them.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
