#!/usr/bin/env node
// Assembles the playground site for GitHub Pages from the built dist/ (DD-122).
//
//   node tools/pages.mjs <outdir>
//
// The site is examples/browser-example.html as index.html, the modules it
// loads followed through their imports (and nothing else), each at its place
// in the site with its import paths adjusted, and a stamp of the version and
// the commit in the page's footer. The folder must be new or empty. Run
// `npm run build` first. .github/workflows/pages.yml deploys the folder;
// tools/visual-pages.mjs checks it in Chromium.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The page, relative to the repository root */
export const PAGE = "examples/browser-example.html";

/** What the page's policy must hold for the site to be built (DD-122) */
export const REQUIRED_POLICY = ["default-src 'none'", "script-src 'self'", "connect-src 'none'"];

/** The module scripts of a page: the `src` of each `<script type="module">` */
function pageScripts(html) {
  const scripts = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const src = /\bsrc="([^"]+)"/.exec(match[1])?.[1];
    if (!/\btype="module"/.test(match[1]) || src === undefined || match[2].trim() !== "") {
      throw new Error(`${PAGE}: every script must be a module loaded from a file (<script type="module" src="...">): ${match[0].slice(0, 80)}`);
    }
    scripts.push(src);
  }
  return scripts;
}

/** The specifiers that a module imports or re-exports, with where each stands in the text */
function moduleImports(code) {
  const found = [];
  const patterns = [
    /^[ \t]*(?:import|export)\b[^;"'`]*?\bfrom\s*(["'])([^"']+)\1/gm,
    /^[ \t]*import\s*(["'])([^"']+)\1/gm,
    /\bimport\(\s*(["'])([^"']+)\1\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const m of code.matchAll(pattern)) found.push({ specifier: m[2], index: m.index + m[0].lastIndexOf(m[2]) });
  }
  return found.sort((a, b) => a.index - b.index);
}

/** Where a file of the repository stands in the site: examples/ at the top, the rest as it is */
function sitePath(file) {
  if (file === PAGE) return "index.html";
  return file.startsWith("examples/") ? file.slice("examples/".length) : file;
}

/** A relative specifier from one place in the site to another */
function specifierBetween(from, to) {
  const path = posix.relative(posix.dirname(from), to);
  return path.startsWith(".") ? path : `./${path}`;
}

/** Runs git in the repository; null when it cannot */
function git(...args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

/**
 * The stamp of the site: the package's version and the commit it is built
 * from (GITHUB_SHA and GITHUB_REF_NAME in a workflow, else git).
 *
 * @returns {{ version: string, commit: string | null, branch: string | null, changed: boolean, repository: string }}
 */
export function stamp() {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const repository = String(pkg.repository?.url ?? "").replace(/^git\+/, "").replace(/\.git$/, "");
  const commit = process.env.GITHUB_SHA || git("rev-parse", "HEAD");
  const branch = process.env.GITHUB_REF_NAME || git("rev-parse", "--abbrev-ref", "HEAD");
  const changed = !process.env.GITHUB_SHA && (git("status", "--porcelain", "--", "src", "examples", "tools/pages.mjs") ?? "") !== "";
  return { version: pkg.version, commit, branch: branch === "HEAD" ? null : branch, changed, repository };
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** The paragraph of the stamp */
function stampHtml({ version, commit, branch, changed, repository }) {
  const at = commit
    ? ` from commit <a href="${escapeHtml(`${repository}/commit/${commit}`)}"><code>${escapeHtml(commit.slice(0, 7))}</code></a>${branch ? ` of <code>${escapeHtml(branch)}</code>` : ""}`
    : " from a tree without a commit";
  const local = changed ? ", with changes not yet committed" : "";
  return `<p id="stamp">suiren ${escapeHtml(version)}, built${at}${local}.</p>`;
}

/**
 * Assembles the site into `outDir`.
 *
 * @param {string} outDir - A new or empty folder
 * @returns {string[]} The files written, as paths in the site
 */
export function assemble(outDir) {
  if (existsSync(outDir) && readdirSync(outDir).length > 0) throw new Error(`${outDir} is not empty: give a new or empty folder`);
  const html = readFileSync(join(root, PAGE), "utf8");
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)?.[1];
  for (const rule of REQUIRED_POLICY) {
    if (!policy?.split(";").some((r) => r.trim() === rule)) throw new Error(`${PAGE}: its Content-Security-Policy must have "${rule}"`);
  }
  /** Repository path to site path and contents */
  const files = new Map();
  const queue = [];
  const reach = (from, specifier) => {
    if (!/^\.\.?\//.test(specifier)) throw new Error(`${from}: only relative imports can be served from the site: "${specifier}"`);
    const file = posix.normalize(posix.join(posix.dirname(from), specifier));
    if (file.startsWith("../") || !(file.startsWith("examples/") || file.startsWith("dist/"))) throw new Error(`${from}: "${specifier}" is outside examples/ and dist/`);
    if (!existsSync(join(root, file))) throw new Error(`${from}: "${specifier}" does not exist${file.startsWith("dist/") ? ' (run "npm run build")' : ""}`);
    if (!files.has(file)) {
      files.set(file, null);
      queue.push(file);
    }
    return file;
  };

  let page = html;
  for (const src of pageScripts(html)) {
    // A page names a file in its own folder without "./"
    const file = reach(PAGE, /^[a-z][a-z0-9+.-]*:|^\.{0,2}\//i.test(src) ? src : `./${src}`);
    page = page.replace(`src="${src}"`, `src="${specifierBetween("index.html", sitePath(file))}"`);
  }
  const stamps = page.match(/<p id="stamp">[\s\S]*?<\/p>/g) ?? [];
  if (stamps.length !== 1) throw new Error(`${PAGE}: needs one <p id="stamp"> for the stamp, has ${stamps.length}`);
  page = page.replace(stamps[0], stampHtml(stamp()));
  files.set(PAGE, page);

  while (queue.length > 0) {
    const file = queue.shift();
    let code = readFileSync(join(root, file), "utf8").replace(/^\/\/# sourceMappingURL=.*$/m, "");
    // Rewrite from the end so that the places found stay valid
    for (const { specifier, index } of moduleImports(code).reverse()) {
      const target = reach(file, specifier);
      const adjusted = specifierBetween(sitePath(file), sitePath(target));
      code = code.slice(0, index) + adjusted + code.slice(index + specifier.length);
    }
    files.set(file, code);
  }

  const written = [];
  for (const [file, contents] of files) {
    const path = join(outDir, sitePath(file));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
    written.push(sitePath(file));
  }
  return written.sort();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [outDir, ...rest] = process.argv.slice(2);
  if (outDir === undefined || rest.length > 0 || outDir.startsWith("-")) {
    console.error("Usage: node tools/pages.mjs <outdir>");
    process.exit(2);
  }
  try {
    const files = assemble(resolve(outDir));
    console.log(`Wrote ${files.length} files to ${relative(process.cwd(), resolve(outDir)) || "."}: ${files.join(", ")}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
