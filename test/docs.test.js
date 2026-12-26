/**
 * Documentation stays consistent: relative links resolve, every decision
 * file is in the index, and every decision mentioned anywhere exists.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/** Markdown files that belong to the project (not dependencies or outputs). */
function markdownFiles() {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!["node_modules", "dist", "test-output", ".git"].includes(entry.name)) walk(path);
      } else if (entry.name.endsWith(".md")) {
        files.push(path);
      }
    }
  };
  walk(".");
  return files;
}

/** Removes fenced code blocks and inline code, where links are only examples. */
function prose(markdown) {
  return markdown.replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1/gm, "").replace(/`[^`\n]*`/g, "");
}

describe("documentation", () => {
  for (const file of markdownFiles()) {
    it(`${file}: relative links resolve`, () => {
      const text = prose(readFileSync(join(root, file), "utf8"));
      for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = decodeURI(match[1].split("#")[0]);
        if (target === "" || /^[a-z]+:/i.test(target)) continue;
        assert.ok(existsSync(join(root, dirname(file), target)), `${file} links to missing ${target}`);
      }
    });
  }

  it("links only to headings that exist", () => {
    /** The anchors GitHub gives the headings of a Markdown file */
    const anchors = (file) => {
      const text = readFileSync(join(root, file), "utf8").replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1/gm, "");
      return new Set(
        [...text.matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)].map((m) =>
          m[1]
            .replace(/[`*]|\[([^\]]*)\]\([^)]*\)/g, "$1")
            .trim()
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s_-]/gu, "")
            .replace(/\s/g, "-")
        )
      );
    };
    let checked = 0;
    for (const file of markdownFiles()) {
      const text = prose(readFileSync(join(root, file), "utf8"));
      for (const match of text.matchAll(/\]\(([^)\s]*)#([^)\s]+)\)/g)) {
        const [, path, fragment] = match;
        if (/^[a-z]+:/i.test(path) || (path !== "" && !path.endsWith(".md"))) continue;
        const target = path === "" ? file : join(dirname(file), decodeURI(path));
        assert.ok(anchors(target).has(decodeURI(fragment).toLowerCase()), `${file} links to ${path}#${fragment}, and ${target} has no such heading`);
        checked++;
      }
    }
    assert.ok(checked >= 10, `${checked} links to headings`);
  });

  it("lists every decision file in docs/DECISIONS.md", () => {
    const index = readFileSync(join(root, "docs/DECISIONS.md"), "utf8");
    for (const file of readdirSync(join(root, "docs/decisions"))) {
      assert.ok(index.includes(`(decisions/${file})`), `${file} is missing from the index`);
    }
  });

  it("mentions only decisions that exist", () => {
    const ids = new Set(readdirSync(join(root, "docs/decisions")).map((f) => f.match(/^DD-[0-9a]+/)[0]));
    // Files of a folder and its subfolders (vscode/dist is a copy of dist)
    const files = (dir) =>
      readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? (e.name === "dist" ? [] : files(join(dir, e.name))) : [join(dir, e.name)]
      );
    const sources = [...markdownFiles(), ...files("src"), ...files("tools"), ...files("vscode").filter((f) => !f.endsWith(".vsix"))];
    for (const file of sources) {
      const text = readFileSync(join(root, file), "utf8");
      for (const [id] of text.matchAll(/DD-\d{3}a?/g)) {
        // "DD-NNN" in instructions is a placeholder, not a reference
        assert.ok(ids.has(id), `${file} mentions ${id}, which has no decision file`);
      }
    }
  });

  it("names only functions and constants that the package exports (README, guide, cookbook, CHANGELOG)", async () => {
    // Written as `name(` or as an upper-case constant; environment variables are no exports
    const notExports = new Set(["CHROMIUM_PATH", "PLAYWRIGHT_BROWSERS_PATH", "SUIREN_SEED_BASE"]);
    const exported = new Set();
    // What the changelog lists as removed is not exported any more: its older sections may still name it
    const removed = new Set();
    for (const [section] of readFileSync(join(root, "CHANGELOG.md"), "utf8").matchAll(/^### Removed\n[^]*?(?=^###? )/gm)) {
      for (const m of section.matchAll(/`([A-Za-z_$][\w$]*)`/g)) removed.add(m[1]);
    }
    for (const entry of ["index", "interactive", "markdown-it", "remark"]) {
      for (const name of Object.keys(await import(`../dist/${entry}.js`))) exported.add(name);
    }
    for (const [file, least] of [["README.md", 0], ["README.ja.md", 0], ["docs/ja/GETTING-STARTED.md", 0], ["docs/GUIDE.md", 10], ["docs/COOKBOOK.md", 0], ["CHANGELOG.md", 10]]) {
      const text = readFileSync(join(root, file), "utf8").replace(/^### Removed\n[^]*?(?=^###? )/gm, "");
      const names = [
        ...[...text.matchAll(/`([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]),
        ...[...text.matchAll(/`([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)`/g)].map((m) => m[1]),
      ];
      assert.ok(names.length >= least, `${file}: names found`);
      for (const name of new Set(names)) {
        assert.ok(exported.has(name) || notExports.has(name) || (file === "CHANGELOG.md" && removed.has(name)), `${file} names ${name}, which the package does not export`);
      }
    }
  });
});

describe("the guide's tables are what the code has (DD-072)", () => {
  const guide = readFileSync(join(root, "docs/GUIDE.md"), "utf8");
  /** The rows of the table under a heading: the cells of each, without the header rows */
  /** The text under a heading, up to the next heading */
  const under = (heading) => {
    const start = guide.indexOf(`\n${heading}\n`);
    assert.ok(start >= 0, `the guide has "${heading}"`);
    return guide.slice(start + heading.length + 2).split(/\n#{2,3} /)[0];
  };
  const table = (heading) => {
    const section = under(heading);
    assert.ok(section.includes("|"), `a table under "${heading}"`);
    return section
      .split("\n")
      .filter((line) => line.startsWith("| `"))
      .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
  };
  /** The properties of an interface, from the declarations the package ships */
  const properties = (file, name) => {
    const text = readFileSync(join(root, "dist", file), "utf8");
    const body = new RegExp(`export interface ${name}[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(text)?.[1];
    assert.ok(body, `${name} in ${file}`);
    return [...body.matchAll(/^ {4}readonly (\w+)\??:/gm)].map((m) => m[1]);
  };
  const named = (rows) => rows.map(([cell]) => /^`(\w+)`$/.exec(cell)?.[1]);

  it("lists every option, and no option that does not exist", () => {
    const layout = properties("metrics.d.ts", "LayoutOptions");
    const drawing = properties("types.d.ts", "RendererOptions");
    assert.ok(layout.length >= 16 && drawing.length >= 10, "the declarations were read");
    // The font family is one option that both the layout and the drawing read
    assert.deepStrictEqual(named(table("### Layout")).sort(), [...layout].sort());
    assert.deepStrictEqual(named(table("### Drawing")).sort(), drawing.filter((name) => name !== "fontFamily").sort());
    const others = [...properties("scroll.d.ts", "ScrollableOptions"), ...properties("markdown.d.ts", "MarkdownOptions"), ...properties("markdown.d.ts", "MarkdownPluginOptions"), ...properties("markdown.d.ts", "MarkdownImageOptions")];
    assert.deepStrictEqual(named(table("### Scroll box and Markdown")).sort(), others.sort());
  });

  it("gives the defaults that the code has: with them written out, the drawing is the same", async () => {
    const { render, renderScrollable, renderMarkdown, syncMarkdownImages } = await import("../dist/index.js");
    const source = readFileSync(join(root, "examples/business/onboarding.swim"), "utf8");
    /** The options whose default the table gives as one value in code marks */
    const defaults = (heading) =>
      table(heading).flatMap(([name, value]) => {
        const literal = /^`([^`]+)`$/.exec(value)?.[1];
        return literal === undefined ? [] : [[name.replace(/`/g, ""), JSON.parse(literal)]];
      });
    const drawn = render(source);
    const written = [...defaults("### Layout"), ...defaults("### Drawing")];
    assert.ok(written.length >= 18, `${written.length} defaults in the tables`);
    for (const [name, value] of written) assert.ok(render(source, { [name]: value }) === drawn, `the default of ${name} is not ${JSON.stringify(value)}`);
    assert.ok(render(source, Object.fromEntries(written)) === drawn);
    // A default that is wrong is noticed
    assert.ok(render(source, { lanePadding: 40 }) !== drawn && render(source, { rowHeight: 80 }) !== drawn);
    const more = Object.fromEntries(defaults("### Scroll box and Markdown"));
    assert.deepStrictEqual(Object.keys(more).sort(), ["imageDir", "lineAnchors", "maxHeight", "namePrefix"]);
    assert.strictEqual(renderScrollable(source, more), renderScrollable(source));
    const page = "# Doc\n\n```swimlane\nA = One\nA: (S) --> A: ((E))\n```\n";
    assert.strictEqual(renderMarkdown(page, more), renderMarkdown(page));
    assert.deepStrictEqual(syncMarkdownImages(page, more), syncMarkdownImages(page));
  });

  /** The help of the built command line, as it prints it; the program is run once for both tests */
  let printed;
  const cliHelp = () => (printed ??= execFileSync(process.execPath, [join(root, "dist/cli.js"), "--help"], { encoding: "utf8" }));
  it("gives the bounds of every numeric option as the code has them (DD-108)", async () => {
    const { NUMBER_BOUNDS, boundsWords } = await import("../dist/options.js");
    const rows = new Map(table("### Layout").map(([name, , meaning]) => [name.replace(/`/g, ""), meaning]));
    assert.ok(Object.keys(NUMBER_BOUNDS).length >= 6);
    for (const [name, bounds] of Object.entries(NUMBER_BOUNDS)) {
      assert.ok(rows.get(name)?.includes(boundsWords(bounds)), `the guide's row of ${name} says "${boundsWords(bounds)}"`);
    }
    assert.ok(rows.get("limits").includes("each a whole number of 1 or more"));
  });

  it("lists every flag of the command line, and no other", () => {
    const help = cliHelp();
    const flags = (text) => [...new Set([...text.matchAll(/(?<![\w-])--[a-z][a-z-]*/g)].map((m) => m[0]))].sort();
    const inHelp = flags(help.slice(help.indexOf("Options:")));
    assert.ok(inHelp.length >= 24, `${inHelp.length} flags in the help`);
    const rows = under("## Command line").split("\n").filter((line) => line.startsWith("| `--"));
    assert.deepStrictEqual(flags(rows.join("\n")), inHelp);
  });

  it("lists every subcommand of the command line, and no other (DD-087)", () => {
    const help = cliHelp();
    const subcommands = (text, indent) => [...text.matchAll(new RegExp(`^${indent}suiren ([a-z]+) `, "gm"))].map((m) => m[1]).sort();
    const inHelp = subcommands(help.slice(0, help.indexOf("Options:")), " {2}");
    assert.deepStrictEqual(inHelp, ["check", "diff", "guide", "ids", "markdown"]);
    assert.deepStrictEqual(subcommands(under("## Command line").split("| Flag |")[0], ""), inHelp);
  });
});

describe("the diagrams in the documents (DD-072)", () => {
  it("are up to date with the blocks they are drawn from", () => {
    const cli = join(root, "dist/cli.js");
    for (const args of [["examples/markdown/README.md", "docs/COOKBOOK.md", "docs/COMPARISON.md", "docs/ja/GETTING-STARTED.md"], ["--dir", "docs/diagrams", "CONTRIBUTING.md", "README.md", "README.ja.md"]]) {
      // Exits with 1 and names the file when a diagram is out of date: run `npm run examples`
      execFileSync(process.execPath, [cli, "markdown", "--check", ...args], { cwd: root, encoding: "utf8", stdio: "pipe" });
    }
  });

  it("show patterns that the check finds nothing in", async () => {
    const { checkDiagram, findSwimlaneBlocks } = await import("../dist/index.js");
    const blocks = findSwimlaneBlocks(readFileSync(join(root, "docs/COOKBOOK.md"), "utf8"));
    assert.ok(blocks.length >= 9);
    for (const block of blocks) {
      assert.match(block.name ?? "", /^cookbook-[a-z]+$/, "every pattern names its picture");
      assert.deepStrictEqual(checkDiagram(block.source), [], block.name);
      // The first line is the title of the picture: a comment, or a title line that is drawn too (DD-081)
      assert.match(block.source, /^(# |title )\S/);
    }
  });

  it("show lanes in the order that the check suggests, in its words (DD-132)", async () => {
    const { applyEdits, checkDiagram, checkFixes, findSwimlaneBlocks } = await import("../dist/index.js");
    const cookbook = readFileSync(join(root, "docs/COOKBOOK.md"), "utf8");
    const { source } = findSwimlaneBlocks(cookbook).find((block) => block.name === "cookbook-lanes");
    assert.deepStrictEqual(checkDiagram(source, { laneSwap: true }), []);
    const other = source.replace("S = Sales\nW = Warehouse", "W = Warehouse\nS = Sales");
    const [finding] = checkDiagram(other, { laneSwap: true });
    assert.ok(cookbook.includes(`\n  ${finding.message}\n`), finding.message);
    assert.strictEqual(applyEdits(other, checkFixes(other, finding)[0].edits), source);
  });

  it("show work done together as the sample it names, with one step across lanes (DD-124)", async () => {
    const { findSwimlaneBlocks, parse } = await import("../dist/index.js");
    const cookbook = readFileSync(join(root, "docs/COOKBOOK.md"), "utf8");
    const joint = findSwimlaneBlocks(cookbook).find((block) => block.name === "cookbook-joint");
    const sample = readFileSync(join(root, "examples/business/contract-review.swim"), "utf8");
    assert.strictEqual(joint?.source.trimEnd(), sample.replace(/^swimlane\n/, "").trimEnd());
    const across = parse(sample).nodes.filter((n) => n.lanes);
    assert.deepStrictEqual(across.map((n) => n.lanes.join("+")), ["S+L+F", "L+F"]);
    assert.match(readFileSync(join(root, "docs/diagrams/cookbook-joint.svg"), "utf8"), /class="suiren-node-group suiren-span"/);
  });

  it("show the plan of an agent as the sample it names, and its command as it prints (DD-096)", async () => {
    const { findSwimlaneBlocks } = await import("../dist/index.js");
    const cookbook = readFileSync(join(root, "docs/COOKBOOK.md"), "utf8");
    const plan = findSwimlaneBlocks(cookbook).find((block) => block.name === "cookbook-plan");
    const sample = readFileSync(join(root, "examples/ai/ai-assisted-development.swim"), "utf8");
    assert.strictEqual(plan?.source.trimEnd(), sample.replace(/^swimlane\n/, "").trimEnd());
    const shown = [...cookbook.matchAll(/```console\n\$ (.*)\n([\s\S]*?)```/g)];
    assert.ok(shown.length >= 1);
    for (const [, command, output] of shown) {
      // `suiren` is the built command line; the shell runs pipes as the reader's would
      const result = spawnSync("sh", ["-c", `suiren() { "${process.execPath}" dist/cli.js "$@"; }; ${command}`], { cwd: root, encoding: "utf8" });
      assert.strictEqual(result.stdout, output, command);
      assert.strictEqual(result.status, 0, command);
    }
  });
});
