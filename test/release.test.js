/**
 * The first release and those after it (DD-077): the release notes come from
 * the changelog, a tag that does not match the versions stops the release,
 * and the versions of both packages are the newest released section of the
 * changelog, so that a version bump without a section is noticed here. A
 * release asked for from GitHub's web page (DD-098) is checked by
 * tools/release-tag.mjs, on a git repository made for the test.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { changelogSection, newestRelease, releaseNotes } from "../tools/release-notes.mjs";
import { checkRelease, tagExists, unreleasedEntries } from "../tools/release-tag.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const tool = fileURLToPath(new URL("../tools/release-notes.mjs", import.meta.url));
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const run = (...args) => spawnSync(process.execPath, [tool, ...args], { encoding: "utf8", cwd: root });

const changelog = [
  "# Changelog",
  "",
  "## [Unreleased]",
  "",
  "### Added",
  "- Not yet released",
  "",
  "## [0.2.0] - 2027-01-10",
  "",
  "### Fixed",
  "- Second",
  "",
  "## [0.1.0] - 2026-11-21",
  "",
  "### Added",
  "- First",
  "",
  "[Unreleased]: https://example.com/compare/v0.2.0...HEAD",
  "[0.2.0]: https://example.com/releases/tag/v0.2.0",
  "",
].join("\n");

describe("release notes (tools/release-notes.mjs)", () => {
  it("takes the section of a version, up to the next heading", () => {
    assert.strictEqual(changelogSection(changelog, "0.2.0"), "### Fixed\n- Second");
  });

  it("ends the last section at the link definitions", () => {
    assert.strictEqual(changelogSection(changelog, "0.1.0"), "### Added\n- First");
  });

  it("has no section for a version that is not released, nor for Unreleased", () => {
    assert.strictEqual(changelogSection(changelog, "0.3.0"), undefined);
    assert.strictEqual(changelogSection(changelog, "Unreleased"), undefined);
  });

  it("names the newest released version, not Unreleased", () => {
    assert.strictEqual(newestRelease(changelog), "0.2.0");
    assert.strictEqual(newestRelease("# Changelog\n\n## [Unreleased]\n- x\n"), undefined);
  });

  it("gives the notes when the tag, both packages, and the changelog agree", () => {
    assert.strictEqual(releaseNotes({ tag: "v0.2.0", packageVersion: "0.2.0", extensionVersion: "0.2.0", changelog }), "### Fixed\n- Second");
  });

  for (const [what, input, message] of [
    ["the extension has another version", { tag: "v0.2.0", packageVersion: "0.2.0", extensionVersion: "0.1.0" }, /package\.json has version 0\.2\.0 but vscode\/package\.json has 0\.1\.0/],
    ["the tag lacks the v", { tag: "0.2.0", packageVersion: "0.2.0", extensionVersion: "0.2.0" }, /the tag 0\.2\.0 does not match the version 0\.2\.0 .*must be v0\.2\.0/],
    ["the tag names another version", { tag: "v0.1.0", packageVersion: "0.2.0", extensionVersion: "0.2.0" }, /the tag v0\.1\.0 does not match the version 0\.2\.0/],
    ["the changelog has no section", { tag: "v0.3.0", packageVersion: "0.3.0", extensionVersion: "0.3.0" }, /CHANGELOG\.md has no section "## \[0\.3\.0\]/],
  ]) {
    it(`refuses when ${what}`, () => {
      assert.throws(() => releaseNotes({ ...input, changelog }), message);
    });
  }

  it("prints the notes of this repository's version from the command line", () => {
    const version = JSON.parse(read("package.json")).version;
    const r = run(`v${version}`);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout, `${changelogSection(read("CHANGELOG.md"), version)}\n`);
    // A section holds its headings; it may begin with a sentence about its entries
    assert.match(r.stdout, /^### /m);
  });

  it("exits 1 with the message for a tag that does not match", () => {
    const r = run("v999.0.0");
    assert.strictEqual(r.status, 1);
    assert.strictEqual(r.stdout, "");
    assert.match(r.stderr, /^release-notes: the tag v999\.0\.0 does not match the version/);
  });

  it("exits 2 with the usage without exactly one tag", () => {
    for (const args of [[], ["v0.1.0", "v0.2.0"]]) {
      const r = run(...args);
      assert.strictEqual(r.status, 2);
      assert.match(r.stderr, /Usage: node tools\/release-notes\.mjs <tag/);
    }
  });
});

describe("versions", () => {
  it("package.json, vscode/package.json, and the newest released section of the changelog name one version", () => {
    const versions = {
      "package.json": JSON.parse(read("package.json")).version,
      "vscode/package.json": JSON.parse(read("vscode/package.json")).version,
      "CHANGELOG.md (newest released section)": newestRelease(read("CHANGELOG.md")),
    };
    assert.strictEqual(new Set(Object.values(versions)).size, 1, `the versions differ: ${JSON.stringify(versions)}; a new version needs both packages bumped and a section "## [version] - date" in CHANGELOG.md`);
  });

  it("every command that names a release, by its tag or by its file, names the version of package.json", () => {
    const { version } = JSON.parse(read("package.json"));
    const files = (dir) =>
      readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]
      );
    // Decisions name the versions of their time, and so may a file that .gitattributes keeps out of the archive
    const attributes = existsSync(new URL("../.gitattributes", import.meta.url)) ? read(".gitattributes") : "";
    const kept = new Set([...attributes.matchAll(/^\/?(\S+)\s.*\bexport-ignore\b/gm)].map((m) => m[1]));
    const documents = ["README.md", "README.ja.md", "vscode/README.md", ...files("docs"), ...files("examples")].filter(
      (f) => /\.(md|txt|yml|html)$/.test(f) && !f.startsWith("docs/decisions/") && !kept.has(f)
    );
    const forms = /suiren#v([\w.-]*\w)|releases\/download\/v([^/\s]+)\/suiren-(\S+?)\.tgz|suiren-swimlane-(\d\S*?)\.vsix/g;
    const wrong = [];
    const byFile = new Set();
    for (const file of documents) {
      for (const [text, ...named] of read(file).matchAll(forms)) {
        if (named.some((v) => v !== undefined && v !== version)) wrong.push(`${file}: ${text}`);
        if (text.endsWith(".tgz")) byFile.add(file);
      }
    }
    assert.deepStrictEqual(wrong, [], `not version ${version}`);
    for (const file of ["README.md", "README.ja.md", "docs/ja/GETTING-STARTED.md", "docs/GUIDE.md", "docs/llms.txt", "vscode/README.md", "examples/markdown/README.md", "examples/markdown/update-diagrams.yml"]) {
      assert.ok(byFile.has(file), `${file} names no release file`);
    }
    // It may write to the repository of whoever copies it, so it never runs main
    assert.doesNotMatch(read("examples/markdown/update-diagrams.yml"), /github:/);
  });

  it("the example workflow for pull requests installs the release of package.json, named in one place", () => {
    const { version } = JSON.parse(read("package.json"));
    const installs = [...read("examples/markdown/check-diagrams.yml").matchAll(/npm install (.+)/g)].map((m) => m[1]);
    assert.deepStrictEqual(installs, [`--global https://github.com/uminekokenimu/suiren/releases/download/v${version}/suiren-${version}.tgz`]);
  });

  it("the release workflow checks the tag before it builds and creates the release last", () => {
    const workflow = read(".github/workflows/release.yml");
    const at = (text) => {
      const i = workflow.indexOf(text);
      assert.ok(i >= 0, `release.yml lacks ${text}`);
      return i;
    };
    const steps = ['run: node tools/release-notes.mjs "$TAG"', "run: npm ci", "run: npm test", "run: npm run vscode", "run: npm pack", "actions/upload-artifact@v7", "actions/download-artifact@v8", 'gh release create "$TAG"'];
    for (let i = 1; i < steps.length; i++) assert.ok(at(steps[i - 1]) < at(steps[i]), `${steps[i - 1]} must come before ${steps[i]}`);
    assert.match(workflow, /^permissions: \{\}\n/m);
  });
});

/** The text of one job of a workflow: from "  name:" to the next job or the end. */
function job(workflow, name) {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `the workflow has no job ${name}`);
  const next = workflow.slice(start + 1).search(/\n  [a-z_-]+:\n/);
  return next < 0 ? workflow.slice(start) : workflow.slice(start, start + 1 + next);
}

describe("a release from GitHub's web page (DD-098)", () => {
  const released = ["# Changelog", "", "## [Unreleased]", "", "## [0.1.0] - 2026-11-21", "", "### Added", "- First", "", "[0.1.0]: https://example.com/releases/tag/v0.1.0", ""].join("\n");
  const later = released.replace("## [Unreleased]\n", "## [Unreleased]\n\n### Fixed\n- After the release\n");
  const versions = { packageVersion: "0.1.0", extensionVersion: "0.1.0" };

  it("reads the entries of Unreleased, up to the next section or the links", () => {
    assert.strictEqual(unreleasedEntries(released), "");
    assert.strictEqual(unreleasedEntries(later), "### Fixed\n- After the release");
    assert.strictEqual(unreleasedEntries("# Changelog\n\n## [Unreleased]\n- x\n\n[Unreleased]: https://example.com\n"), "- x");
    assert.strictEqual(unreleasedEntries("# Changelog\n"), "");
  });

  it("gives the tag when the commit released the version", () => {
    assert.strictEqual(checkRelease({ version: "0.1.0", ...versions, changelog: released }), "v0.1.0");
  });

  for (const [what, input, message] of [
    ["the version has a v", { version: "v0.1.0" }, /the version "v0\.1\.0" is not a version such as 0\.1\.0/],
    ["the version is not one", { version: "0.1" }, /the version "0\.1" is not a version/],
    ["the packages have another version", { version: "0.2.0" }, /the tag v0\.2\.0 does not match the version 0\.1\.0/],
    ["the extension has another version", { version: "0.1.0", extensionVersion: "0.0.9" }, /vscode\/package\.json has 0\.0\.9/],
    ["the changelog has no section", { version: "0.1.0", changelog: "# Changelog\n\n## [Unreleased]\n" }, /CHANGELOG\.md has no section "## \[0\.1\.0\]/],
    ["the commit is later than the release", { version: "0.1.0", changelog: later }, /entries under "Unreleased", so it is not the commit that released 0\.1\.0/],
  ]) {
    it(`refuses when ${what}`, () => {
      assert.throws(() => checkRelease({ ...versions, changelog: released, ...input }), message);
    });
  }

  it("creates a tag that is missing, keeps one on the commit, and refuses one elsewhere", () => {
    assert.strictEqual(tagExists("v0.1.0", undefined, "abc"), false);
    assert.strictEqual(tagExists("v0.1.0", "abc", "abc"), true);
    assert.throws(() => tagExists("v0.1.0", "def", "abc"), /the tag v0\.1\.0 already exists on commit def, not on abc; a released tag is never moved/);
  });

  describe("from the command line, in a clone", () => {
    const tool = fileURLToPath(new URL("../tools/release-tag.mjs", import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), "suiren-release-"));
    const git = (...args) => {
      const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
      assert.strictEqual(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const commit = (version, changelog) => {
      mkdirSync(join(dir, "vscode"), { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ version }));
      writeFileSync(join(dir, "vscode/package.json"), JSON.stringify({ version }));
      writeFileSync(join(dir, "CHANGELOG.md"), changelog);
      git("add", "-A");
      git("commit", "-q", "-m", version);
      return git("rev-parse", "HEAD");
    };
    const tagTool = (...args) => spawnSync(process.execPath, [tool, ...args], { cwd: dir, encoding: "utf8" });
    git("init", "-q", "-b", "main");
    const release = commit("0.1.0", released);
    const head = commit("0.1.0", later);
    git("checkout", "-q", "-b", "side", release);
    const side = commit("0.1.0", released.replace("- First", "- First, on a side branch"));
    git("checkout", "-q", "main");

    it("prints the tag, the whole commit, and that the tag is still to be created", () => {
      const r = tagTool("0.1.0", release.slice(0, 7), "main");
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(r.stdout, `tag=v0.1.0\nsha=${release}\nexists=false\n`);
    });

    it("takes the commit that an annotated tag names", () => {
      git("tag", "-a", "-m", "candidate", "candidate", release);
      assert.strictEqual(tagTool("0.1.0", "candidate", "main").stdout, `tag=v0.1.0\nsha=${release}\nexists=false\n`);
      git("tag", "-d", "candidate");
    });

    it("refuses the head of the branch when it is later than the release (the default commit)", () => {
      const r = tagTool("0.1.0", head, "main");
      assert.strictEqual(r.status, 1);
      assert.strictEqual(r.stdout, "");
      assert.match(r.stderr, /^release-tag: CHANGELOG\.md at this commit has entries under "Unreleased"/);
    });

    it("refuses a commit that is not on the branch, and one that is not there", () => {
      assert.match(tagTool("0.1.0", side, "main").stderr, new RegExp(`^release-tag: the commit ${side} is not on main`));
      const r = tagTool("0.1.0", "0000000", "main");
      assert.strictEqual(r.status, 1);
      assert.match(r.stderr, /^release-tag: no commit 0000000 in this clone/);
    });

    it("keeps a tag on the commit and refuses one on another commit", () => {
      git("tag", "v0.1.0", release);
      assert.strictEqual(tagTool("0.1.0", release, "main").stdout, `tag=v0.1.0\nsha=${release}\nexists=true\n`);
      git("tag", "-f", "-a", "-m", "moved", "v0.1.0", side);
      const r = tagTool("0.1.0", release, "main");
      assert.strictEqual(r.status, 1);
      assert.match(r.stderr, new RegExp(`^release-tag: the tag v0\\.1\\.0 already exists on commit ${side}, not on ${release}`));
      git("tag", "-d", "v0.1.0");
    });

    it("exits 2 with the usage without exactly three arguments", () => {
      for (const args of [[], ["0.1.0", release]]) {
        const r = tagTool(...args);
        assert.strictEqual(r.status, 2);
        assert.match(r.stderr, /Usage: node tools\/release-tag\.mjs <version/);
      }
      rmSync(dir, { recursive: true, force: true });
    });
  });

  it("the workflow checks with its own tool, creates the tag unless dry, then runs the one build and publish", () => {
    const workflow = read(".github/workflows/release.yml");
    assert.match(workflow, /^on:\n  push:\n    tags: \["v\*"\]\n  workflow_dispatch:\n/m);
    assert.match(workflow, /\n      version:\n(        .*\n)*?        required: true\n/);
    assert.match(workflow, /\n      commit:\n(        .*\n)*?        default: ""\n/);
    assert.match(workflow, /\n      dry_run:\n(        .*\n)*?        type: boolean\n        default: true\n/);

    const tag = job(workflow, "tag");
    assert.match(tag, /if: github\.event_name == 'workflow_dispatch'/);
    assert.match(tag, /\n    permissions:\n      contents: write\n/);
    // The tool comes from the workflow's own commit: the checkout names no other ref
    assert.match(tag, /- uses: actions\/checkout@v7\n        with:\n          fetch-depth: 0\n          persist-credentials: false\n/);
    assert.ok(!/\n          ref:/.test(tag), "the tag job must check out its own commit");
    assert.match(tag, /COMMIT: \$\{\{ inputs\.commit \|\| github\.sha \}\}/);
    assert.match(tag, /shell: bash\n        run: node tools\/release-tag\.mjs "\$VERSION" "\$COMMIT" "\$BRANCH" \| tee -a "\$GITHUB_OUTPUT"/);
    assert.ok(tag.indexOf("tools/release-tag.mjs") < tag.indexOf("git/refs"), "the check comes before the tag is created");
    assert.match(tag, /if: \$\{\{ !inputs\.dry_run && steps\.check\.outputs\.exists == 'false' \}\}\n(        .*\n)*?        run: gh api "repos\/\$GITHUB_REPOSITORY\/git\/refs" -f ref="refs\/tags\/\$TAG" -f sha="\$SHA"/);

    const build = job(workflow, "build");
    assert.match(build, /needs: tag\n    if: \$\{\{ !cancelled\(\) && \(github\.event_name == 'push' \|\| needs\.tag\.result == 'success'\) \}\}/);
    assert.match(build, /\n    permissions:\n      contents: read\n/);
    assert.match(build, /TAG: \$\{\{ needs\.tag\.outputs\.tag \|\| github\.ref_name \}\}/);
    assert.match(build, /ref: \$\{\{ needs\.tag\.outputs\.sha \}\}\n          persist-credentials: false\n/);
    assert.match(build, /if-no-files-found: error/);

    const publish = job(workflow, "publish");
    assert.match(publish, /needs: \[tag, build\]\n    if: \$\{\{ !cancelled\(\) && needs\.build\.result == 'success' \}\}/);
    assert.match(publish, /\n    permissions:\n      contents: write\n/);
    assert.match(publish, /TAG: \$\{\{ needs\.tag\.outputs\.tag \|\| github\.ref_name \}\}/);
    // It takes what the build made and nothing from the repository
    assert.doesNotMatch(publish, /actions\/(checkout|setup-node)@/);
    assert.match(publish, /- name: Show what a release would hold \(dry run\)\n        if: \$\{\{ inputs\.dry_run \}\}\n/);
    assert.match(publish, /- name: Create the release\n        if: \$\{\{ !inputs\.dry_run \}\}\n/);
    assert.match(publish, /gh release create "\$TAG" --verify-tag --repo "\$GITHUB_REPOSITORY"/);
    const name = (text, action) => new RegExp(`uses: actions/${action}@v\\d+\\n        with:\\n          name: (\\S+)\\n`).exec(text)?.[1];
    assert.ok(name(build, "upload-artifact"), "the build uploads under a name");
    assert.strictEqual(name(publish, "download-artifact"), name(build, "upload-artifact"));
    // One set of release steps, not a copy for the button
    for (const step of ["run: npm test", "gh release create", "tools/release-notes.mjs \"$TAG\""]) {
      assert.strictEqual(workflow.split(step).length - 1, 1, `${step} must stand in the workflow once`);
    }
  });
});

describe("what the workflows may do (DD-153)", () => {
  const workflows = readdirSync(join(root, ".github/workflows")).map((file) => ({ file, text: read(`.github/workflows/${file}`).replace(/^\s*#.*\n/gm, "") }));
  /** Every job of a workflow with what it says it may do: its own permissions, or else the workflow's */
  const jobs = ({ file, text }) => {
    const [head, body] = text.split(/^jobs:\n/m);
    const permissions = (from, indent) => new RegExp(`^${indent}permissions:(.*\\n(?:${indent}  .*\\n)*)`, "m").exec(from)?.[1];
    return body.split(/^(?=  [\w-]+:\n)/m).map((own) => ({ file, name: own.trim().split(":")[0], text: own, may: permissions(own, "    ") ?? permissions(head, "") ?? "" }));
  };

  it("every workflow says what it may do", () => {
    for (const { file, text } of workflows) assert.match(text, /^permissions:( \{\}\n|\n  contents: read\n)/m, file);
  });

  it("no checkout keeps its credentials, for no job pushes with git", () => {
    for (const { file, name, text } of workflows.flatMap(jobs)) {
      for (const step of text.split(/^(?=      - )/m)) {
        if (step.includes("actions/checkout@")) assert.match(step, /\n          persist-credentials: false\n/, `${file} ${name}`);
      }
    }
  });

  it("a job that may write the repository installs nothing and runs no package's code", () => {
    const writing = workflows.flatMap(jobs).filter((j) => /contents: write|write-all/.test(j.may));
    for (const { name, text } of writing) {
      // The job "tag" runs one script of the workflow's own commit, with nothing installed
      const rest = name === "tag" ? text.replace("run: node tools/release-tag.mjs ", "run: ") : text;
      assert.doesNotMatch(rest, /(?<![\w./-])(npm|npx|node)(?![\w-])/, `the job ${name}`);
    }
    assert.deepStrictEqual(writing.map((j) => `${j.file} ${j.name}`), ["release.yml tag", "release.yml publish"]);
  });
});

describe("the heavy tier's workflow (DD-041, DD-099)", () => {
  /** The `paths` of the pull_request trigger of heavy.yml */
  const heavyPaths = () => {
    const lines = read(".github/workflows/heavy.yml").split("\n");
    const at = lines.findIndex((l) => /^\s+paths:\s*$/.test(l));
    const paths = [];
    for (const l of lines.slice(at + 1)) {
      const m = /^\s+-\s+"([^"]+)"\s*$/.exec(l);
      if (!m) break;
      paths.push(m[1]);
    }
    return paths;
  };
  /** Does a GitHub path pattern (`*`, `**`) match the file? */
  const matches = (pattern, file) =>
    new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*")}$`).test(file);
  const covered = (file) => heavyPaths().some((p) => matches(p, file));
  /** Every source module the layout imports, directly or through others */
  const reachable = (entry) => {
    const seen = new Set();
    const visit = (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const m of read(file).matchAll(/from\s+"(\.[^"]+)"/g)) visit(`src/${m[1].replace(/^\.\//, "").replace(/\.js$/, ".ts")}`);
    };
    visit(entry);
    return [...seen];
  };

  it("runs for every module the layout reaches", () => {
    const modules = reachable("src/layout.ts");
    assert.ok(modules.length > 10, `expected the layout to reach many modules, got ${modules.length}`);
    const missing = modules.filter((f) => !covered(f));
    assert.deepStrictEqual(missing, [], `modules the layout imports that heavy.yml does not watch: ${missing.join(", ")}`);
  });

  it("runs for a module added later, for the heavy tests, their generators and the package files", () => {
    for (const f of ["src/newmodule.ts", "test/heavy/scale.test.js", "test/generators.js", "test/invariants.js", "package.json", "package-lock.json", "tsconfig.json"]) {
      assert.ok(covered(f), `heavy.yml does not watch ${f}`);
    }
  });

  it("runs for every file of test/ that a heavy test imports, such as the cases it shares with the fast tier (DD-110)", () => {
    const helpers = new Set();
    for (const name of readdirSync(new URL("../test/heavy/", import.meta.url))) {
      if (!name.endsWith(".js")) continue;
      for (const m of read(`test/heavy/${name}`).matchAll(/from\s+"\.\.\/([^./"][^"]*)"/g)) helpers.add(`test/${m[1]}`);
    }
    assert.ok(helpers.has("test/tiers.js") && helpers.has("test/generators.js"), [...helpers].join(", "));
    const missing = [...helpers].filter((f) => !covered(f));
    assert.deepStrictEqual(missing, [], `files the heavy tests import that heavy.yml does not watch: ${missing.join(", ")}`);
  });
  it("runs for the samples and scripts that the heavy tests, their helpers and the job read (DD-099)", () => {
    // Every test file of the heavy tier and the helpers it imports, followed through relative imports
    const files = new Set();
    const visit = (file) => {
      if (files.has(file)) return;
      files.add(file);
      for (const m of read(file).matchAll(/from\s+"(\.[^"]+\.m?js)"/g)) {
        const next = join(file, "..", m[1]).replace(/\\/g, "/");
        if (next.startsWith("test/")) visit(next);
      }
    };
    for (const name of readdirSync(new URL("../test/heavy/", import.meta.url))) if (name.endsWith(".js")) visit(`test/heavy/${name}`);
    // What they read from examples/: a folder (with a file name made up at run time) or a named file
    const needed = new Set();
    const below = (dir) =>
      readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? below(`${dir}${e.name}/`) : [`${dir}${e.name}`]));
    for (const file of files) {
      for (const m of read(file).matchAll(/examples\/([^"'`]*)/g)) {
        const [path] = m[1].split("$");
        if (m[1].includes("$") || path.endsWith("/") || path === "") {
          const dir = `examples/${path.slice(0, path.lastIndexOf("/") + 1)}`;
          // The samples are the .swim files; a folder of their own is read as a whole
          for (const f of below(dir)) if (dir !== "examples/" || f.endsWith(".swim")) needed.add(f);
        } else if (/\.\w+$/.test(path)) needed.add(`examples/${path}`);
      }
    }
    // And the scripts that the job itself runs
    for (const m of read(".github/workflows/heavy.yml").matchAll(/\bnode\s+(\S+\.mjs)/g)) needed.add(m[1]);
    for (const f of ["examples/business/ringi.swim", "examples/diff/purchase-approval.new.swim", "examples/render-all.mjs"]) {
      assert.ok(needed.has(f), `the search for what the heavy tier reads should find ${f}`);
    }
    const missing = [...needed].filter((f) => !covered(f));
    assert.deepStrictEqual(missing, [], `files the heavy tier reads or runs that heavy.yml does not watch: ${missing.join(", ")}`);
  });
});

describe("the visual workflow's paths (DD-025)", () => {
  const globToRegExp = (pattern) =>
    new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*")}$`);
  /** Does the workflow start for a change to the file? As on GitHub: the last pattern that matches decides, `!` takes out */
  const starts = (file) => {
    let result = false;
    for (const m of read(".github/workflows/visual.yml").matchAll(/^\s+-\s+"(!?)([^"]+)"\s*$/gm)) if (globToRegExp(m[2]).test(file)) result = m[1] === "";
    return result;
  };

  it("starts for every tool that the visual check uses, and for no release tool", () => {
    const used = new Set();
    const visit = (file) => {
      if (used.has(file)) return;
      used.add(file);
      for (const m of read(file).matchAll(/from\s+"(\.\/[^"]+\.m?js)"/g)) visit(`tools/${m[1].slice(2)}`);
    };
    visit("tools/visual-check.mjs");
    assert.ok(used.has("tools/browser.mjs") && used.has("tools/visual-print.mjs"), [...used].join(", "));
    for (const file of used) assert.ok(starts(file), `visual.yml does not start for ${file}`);
    for (const name of readdirSync(new URL("../tools/", import.meta.url))) {
      if (name.startsWith("release-")) assert.ok(!starts(`tools/${name}`), `visual.yml should not start for ${name}`);
    }
  });
});

describe("the packer of the VS Code extension (DD-153)", () => {
  const json = (path) => JSON.parse(read(path));
  const scripts = json("package.json").scripts;

  it("no script of package.json fetches a program by name", () => {
    for (const [name, script] of Object.entries(scripts)) assert.doesNotMatch(script, /\bnpx\s+(--yes|-y)\b/, `the script ${name}`);
  });

  it("is installed from a lock file of its own, without install scripts", () => {
    const wanted = json("tools/packer/package.json").devDependencies["@vscode/vsce"];
    assert.match(wanted, /^\d+\.\d+\.\d+$/, "one exact version");
    assert.strictEqual(json("tools/packer/package-lock.json").packages["node_modules/@vscode/vsce"].version, wanted);
    assert.match(scripts.vscode, /&& npm ci --prefix tools\/packer --ignore-scripts && cd vscode && node \.\.\/tools\/packer\/node_modules\/@vscode\/vsce\/vsce package --no-dependencies$/);
  });

  it("matches file patterns with a version past the advisories of its matcher (DD-166)", () => {
    const override = json("tools/packer/package.json").overrides?.minimatch;
    const locked = json("tools/packer/package-lock.json").packages["node_modules/minimatch"]?.version;
    assert.ok(locked, "the lock file names the matcher");
    const [major, minor, patch] = locked.split(".").map(Number);
    assert.ok(major > 11 || (major === 11 && (minor > 0 || patch >= 8)), `minimatch ${locked}: 11.0.8 or later`);
    // The override goes when the packer itself asks for such a version; until then it must be there.
    const asked = json("tools/packer/package-lock.json").packages["node_modules/@vscode/vsce"].dependencies.minimatch;
    if (Number(/^\^?(\d+)\./.exec(asked)?.[1]) < 11) assert.strictEqual(override, "^11.0.8");
  });
});
