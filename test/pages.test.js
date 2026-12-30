/**
 * The playground site for GitHub Pages (DD-122): tools/pages.mjs assembles it
 * from dist/ into a folder, as the workflow does. The site holds the page and
 * exactly the modules it loads, every import resolves inside it, nothing is
 * Node-only, the page's policy allows no connection and no outside resource,
 * the footer carries the stamp, and every sample of the page draws cleanly.
 * tools/visual-pages.mjs uses the site in Chromium (the visual check).
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkDiagram, parse, render } from "../dist/index.js";
import { SAMPLES } from "../examples/browser-samples.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const tool = join(root, "tools/pages.mjs");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const run = (args, env = {}) => spawnSync(process.execPath, [tool, ...args], { encoding: "utf8", cwd: root, env: { ...process.env, GITHUB_SHA: "", GITHUB_REF_NAME: "", ...env } });

/** Every file below a folder, as site paths */
function filesIn(dir, prefix = "") {
  return readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? filesIn(join(dir, name), `${prefix}${name}/`) : [`${prefix}${name}`]));
}

/** The specifiers that the statements of a module import or re-export (not words in its comments) */
const specifiers = (code) =>
  [...code.matchAll(/^[ \t]*(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']|^[ \t]*import\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/gm)].map((m) => m[1] ?? m[2] ?? m[3]);

/** The directives of a Content-Security-Policy, as name to sources */
const directives = (policy) => new Map(policy.split(";").map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name, ...sources]) => [name, sources]));

let site;
before(() => {
  site = mkdtempSync(join(tmpdir(), "suiren-pages-test-"));
  const r = run([site]);
  assert.strictEqual(r.status, 0, r.stderr);
});
after(() => rmSync(site, { recursive: true, force: true }));

describe("the playground site (DD-122)", () => {
  it("holds the page, its scripts, and exactly the modules they import, followed through", () => {
    const files = filesIn(site).sort();
    const reached = new Set(["index.html"]);
    const queue = [...readFileSync(join(site, "index.html"), "utf8").matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => posix.normalize(m[1]));
    while (queue.length > 0) {
      const file = queue.shift();
      if (reached.has(file)) continue;
      reached.add(file);
      assert.ok(files.includes(file), `${file} is imported but not in the site`);
      for (const s of specifiers(readFileSync(join(site, file), "utf8"))) {
        assert.match(s, /^\.\.?\//, `${file} imports "${s}", which the site cannot serve`);
        const target = posix.normalize(posix.join(posix.dirname(file), s));
        assert.ok(!target.startsWith("../"), `${file}: "${s}" leaves the site`);
        queue.push(target);
      }
    }
    assert.deepStrictEqual(files, [...reached].sort(), "every file of the site is reached from the page, and nothing else is there");
    for (const name of ["browser-example.js", "browser-samples.js", "browser-guide.js", "browser-ai.js", "browser-check.js", "browser-pair.js", "browser-share.js", "dist/index.js", "dist/interactive.js"]) assert.ok(files.includes(name), name);
    assert.ok(!files.includes("dist/cli.js"), "the command line is not part of the site");
    assert.ok(files.every((f) => f === "index.html" || f.endsWith(".js")), files.join(", "));
  });

  it("serves the modules of dist/ as they are built", () => {
    for (const file of filesIn(site).filter((f) => f.startsWith("dist/"))) {
      assert.strictEqual(readFileSync(join(site, file), "utf8"), readFileSync(join(root, file), "utf8").replace(/^\/\/# sourceMappingURL=.*$/m, ""), file);
    }
  });

  it("imports no Node.js module anywhere", () => {
    for (const file of filesIn(site)) {
      const code = readFileSync(join(site, file), "utf8");
      assert.doesNotMatch(code, /["']node:/, file);
      for (const s of specifiers(code)) assert.match(s, /^\.\.?\//, `${file} imports "${s}"`);
    }
  });

  it("loads in a module loader from the site alone (all but the page's script, which needs a document)", async () => {
    const index = await import(pathToFileURL(join(site, "dist/index.js")).href);
    assert.match(index.render("A = One\nA: (Begin) --> A: ((End))"), /^<svg/);
    await import(pathToFileURL(join(site, "dist/interactive.js")).href);
    const { SAMPLES: served } = await import(pathToFileURL(join(site, "browser-samples.js")).href);
    assert.deepStrictEqual(served, SAMPLES);
  });

  it("carries a policy that allows no connection, no outside resource, and no inline script", () => {
    const html = readFileSync(join(site, "index.html"), "utf8");
    const metas = [...html.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/g)];
    assert.strictEqual(metas.length, 1);
    assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf("<script"), "the policy comes before every script");
    const policy = directives(metas[0][1]);
    assert.deepStrictEqual(policy.get("default-src"), ["'none'"]);
    assert.deepStrictEqual(policy.get("connect-src"), ["'none'"]);
    assert.deepStrictEqual(policy.get("script-src"), ["'self'"]);
    assert.deepStrictEqual(policy.get("style-src"), ["'self'", "'unsafe-inline'"], "the drawing's own styles are inline");
    assert.deepStrictEqual(policy.get("img-src"), ["blob:"], "the PNG download draws a blob: image");
    assert.deepStrictEqual(policy.get("base-uri"), ["'none'"]);
    assert.deepStrictEqual(policy.get("form-action"), ["'none'"]);
    for (const [name, sources] of policy) {
      for (const s of sources) assert.doesNotMatch(s, /^(https?:|\*|data:|'unsafe-eval'|'strict-dynamic')/, `${name} ${s}`);
    }
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, "no inline script");
    assert.doesNotMatch(html, /<(?:link|img|iframe|object|embed|source|audio|video)\b/i, "no resource but the scripts");
    assert.doesNotMatch(html, /\bsrc="(?:https?:)?\/\//, "no script from elsewhere");
    assert.doesNotMatch(html, /@import|url\(/, "no style that loads something");
  });

  it("is the page itself, with the stamp of the version and the commit in its footer", () => {
    const html = readFileSync(join(site, "index.html"), "utf8");
    const page = readFileSync(join(root, "examples/browser-example.html"), "utf8");
    // A tree without Git (a downloaded archive) has no commit to name, and the stamp says so
    let commit = null;
    try {
      commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      // No Git, or no repository
    }
    const stamp = /<p id="stamp">([\s\S]*?)<\/p>/.exec(html)[1];
    const built = `^suiren ${pkg.version.replace(/\./g, "\\.")}, built from `;
    if (commit === null) assert.match(stamp, new RegExp(`${built}a tree without a commit`));
    else assert.match(stamp, new RegExp(`${built}commit <a href="https://github\\.com/uminekokenimu/suiren/commit/${commit}"><code>${commit.slice(0, 7)}</code></a>`));
    assert.match(page, /<p id="stamp">A local copy[^<]*no version stamp\.<\/p>/, "the local example says that it has no stamp");
    const strip = (s) => s.replace(/<p id="stamp">[\s\S]*?<\/p>/, "").replace(/src="\.\/browser-example\.js"/, 'src="browser-example.js"');
    assert.strictEqual(strip(html), strip(page), "the site's page differs from the example only in its stamp and its script path");
    const script = readFileSync(join(site, "browser-example.js"), "utf8");
    const source = readFileSync(join(root, "examples/browser-example.js"), "utf8");
    assert.strictEqual(script, source.replaceAll('"../dist/', '"./dist/'));
  });

  it("names the commit and the branch that a workflow gives", () => {
    const dir = mkdtempSync(join(tmpdir(), "suiren-pages-test-"));
    try {
      const sha = "0123456789abcdef0123456789abcdef01234567";
      const r = run([dir], { GITHUB_SHA: sha, GITHUB_REF_NAME: "main" });
      assert.strictEqual(r.status, 0, r.stderr);
      const stamp = /<p id="stamp">([\s\S]*?)<\/p>/.exec(readFileSync(join(dir, "index.html"), "utf8"))[1];
      assert.strictEqual(stamp, `suiren ${pkg.version}, built from commit <a href="https://github.com/uminekokenimu/suiren/commit/${sha}"><code>0123456</code></a> of <code>main</code>.`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("says so when the tree has no commit to name (no Git, as in a downloaded archive)", () => {
    const dir = mkdtempSync(join(tmpdir(), "suiren-pages-test-"));
    try {
      // No folder to find git in
      const r = run([dir], { PATH: "", Path: "" });
      assert.strictEqual(r.status, 0, r.stderr);
      const stamp = /<p id="stamp">([\s\S]*?)<\/p>/.exec(readFileSync(join(dir, "index.html"), "utf8"))[1];
      assert.strictEqual(stamp, `suiren ${pkg.version}, built from a tree without a commit.`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses a folder that is not empty, and runs without one only to say how", () => {
    const dir = mkdtempSync(join(tmpdir(), "suiren-pages-test-"));
    try {
      writeFileSync(join(dir, "keep.txt"), "x");
      const r = run([dir]);
      assert.strictEqual(r.status, 1);
      assert.match(r.stderr, /is not empty/);
      assert.deepStrictEqual(readdirSync(dir), ["keep.txt"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const usage = run([]);
    assert.strictEqual(usage.status, 2);
    assert.match(usage.stderr, /Usage: node tools\/pages\.mjs <outdir>/);
  });
});

describe("a diagram that comes by a link is drawn within limits (DD-163)", () => {
  /** A short text that takes long to draw: arrows between some hundred steps of eight lanes, in no order */
  const fan = (arrows) => [...Array.from({ length: 8 }, (_, i) => `L${i} = L`), ...Array.from({ length: arrows }, (_, i) => `L${i % 8}: ${(i * 31) % 400} --> L${(i * 5) % 8}: ${(i * 17) % 400}`)].join("\n");
  /** Whether an error says that a diagram is over a limit */
  const overLimit = (e) => ["lanes", "nodes", "edges", "work"].includes(e.details?.limit);

  it("the limits admit every sample and every example but the largest, and change no drawing of them", async () => {
    const { LINK_LIMITS } = await import("../examples/browser-share.js");
    const examples = filesIn(join(root, "examples")).filter((name) => name.endsWith(".swim"));
    const texts = [...SAMPLES.map((s) => [s.id, s.source]), ...examples.map((name) => [name, readFileSync(join(root, "examples", name), "utf8")])];
    assert.ok(texts.length >= 40, `${texts.length} texts`);
    const refused = [];
    for (const [name, text] of texts) {
      // What the options of a link can ask for
      for (const options of [{}, { orientation: "horizontal" }, { laneOrder: "auto" }, { uniform: true }, { packedGroups: "side" }]) {
        try {
          assert.strictEqual(render(text, { ...options, limits: LINK_LIMITS }), render(text, options), `${name} ${JSON.stringify(options)}: the drawing without limits`);
        } catch (e) {
          if (!overLimit(e)) throw e;
          refused.push(`${name} ${JSON.stringify(options)}: ${e.details.limit}`);
          break;
        }
      }
    }
    // 1110 steps and 2121 arrows, many seconds: its reader decides
    assert.deepStrictEqual(refused, ["large/machine.swim {}: nodes"]);
  });

  it("a short text that takes many seconds is refused soon", async () => {
    const { LINK_LIMITS } = await import("../examples/browser-share.js");
    for (const arrows of [200, 400, 2200]) {
      const began = performance.now();
      assert.throws(() => render(fan(arrows), { limits: LINK_LIMITS }), overLimit, `${arrows} arrows`);
      const took = performance.now() - began;
      assert.ok(took < 2000, `${arrows} arrows: refused after ${Math.round(took)} ms`);
    }
  });

  it("the page draws the text of a link within them, and offers to draw it anyway", async () => {
    const { HEAVY_LINK } = await import("../examples/browser-share.js");
    assert.match(HEAVY_LINK, /was not drawn/);
    const page = readFileSync(join(site, "index.html"), "utf8");
    assert.match(page, /<div id="heavyAnswers" role="group" aria-labelledby="linkSaid" hidden>\s*<button id="drawAnyway">Draw it anyway<\/button>\s*<\/div>/);
    const script = readFileSync(join(site, "browser-example.js"), "utf8");
    // Both views draw the link's text within the limits while the page is cautious, and only then
    assert.strictEqual(script.split("limits: LINK_LIMITS").length - 1, 1);
    assert.match(script, /cautious \? \{ \.\.\.options, limits: LINK_LIMITS \} : options/);
  });
});

describe("the samples of the page (DD-122)", () => {
  it("are a few, with distinct names, in English and in Japanese", () => {
    assert.ok(SAMPLES.length >= 2 && SAMPLES.length <= 5, `${SAMPLES.length}`);
    assert.strictEqual(new Set(SAMPLES.map((s) => s.id)).size, SAMPLES.length);
    assert.ok(SAMPLES.some((s) => s.lang === "en"));
    assert.ok(SAMPLES.some((s) => s.lang === "ja" && /[぀-ヿ一-鿿]/.test(s.source)));
    assert.strictEqual(SAMPLES[0].lang, "en", "the page opens with an English sample");
  });

  for (const sample of SAMPLES) {
    it(`${sample.id}: parses, draws, and passes the check; lanes and a decision with labelled answers`, () => {
      const parsed = parse(sample.source);
      assert.ok(parsed.lanes.length >= 3, "lanes");
      assert.ok(sample.source.split("\n").length <= 16, "small enough to read at once");
      const decisions = parsed.nodes.filter((n) => n.type === "decision");
      assert.ok(decisions.length >= 1, "a decision");
      for (const d of decisions) {
        const out = parsed.edges.filter((e) => e.from === d.id);
        assert.ok(out.length >= 2 && out.every((e) => e.label), `the answers of ${d.label} are labelled`);
      }
      assert.match(render(sample.source), /^<svg/);
      assert.match(render(sample.source, { theme: "dark", interactive: true }), /^<svg/);
      assert.deepStrictEqual(checkDiagram(sample.source).map((f) => f.message), []);
      assert.deepStrictEqual(checkDiagram(sample.source, { locale: "ja" }).map((f) => f.message), []);
    });
  }
});
