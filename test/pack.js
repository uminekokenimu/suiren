/**
 * Packing the package in a test without touching the tree (DD-105): test
 * files run side by side, so nothing may write into dist/ while they run.
 */

import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/**
 * The names, sizes and modification times of the files under dist/: equal
 * before and after a step when that step wrote nothing there.
 *
 * @returns {string} One line per file
 */
export function distStamp() {
  const dist = join(root, "dist");
  return readdirSync(dist, { recursive: true })
    .map(String)
    .sort()
    .map((name) => {
      const stat = statSync(join(dist, name));
      return `${name} ${stat.size} ${stat.mtimeMs}`;
    })
    .join("\n");
}

/**
 * Packs the package as `npm pack` packs this tree, from a copy of it, so that
 * nothing is written into the tree. npm 10 (Node.js 22) runs the `prepare`
 * script of a folder it packs in spite of `--ignore-scripts` (its pacote 19
 * does not pass the option on; pacote 20 and npm 11 do), and that script
 * builds dist/. The copy holds every file at the top of the tree, the folders
 * that `files` names (dist/ as the test run built it, docs/ with its
 * .npmignore), src/ and tsconfig.json, and node_modules as a link, so that
 * the build of npm 10 runs there as it would here.
 *
 * @param {string} destination Folder for the tarball; none for a dry run
 * @returns {{ filename: string, files: string[] }} The tarball's name and the paths it holds
 */
export function packTree(destination) {
  const stage = mkdtempSync(join(tmpdir(), "suiren-stage-"));
  try {
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const folders = new Set(["src", ...manifest.files.map((pattern) => pattern.split("/")[0])]);
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (entry.isFile()) copyFileSync(join(root, entry.name), join(stage, entry.name));
      else if (entry.isDirectory() && folders.has(entry.name)) cpSync(join(root, entry.name), join(stage, entry.name), { recursive: true });
    }
    symlinkSync(join(root, "node_modules"), join(stage, "node_modules"), "junction");
    // npm is not ours to cover
    const env = { ...process.env, NODE_V8_COVERAGE: "" };
    const args = ["pack", "--json", "--ignore-scripts", ...(destination ? ["--pack-destination", resolve(destination)] : ["--dry-run"])];
    const run = execFileSync("npm", args, { cwd: stage, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], shell: process.platform === "win32" });
    const result = JSON.parse(run);
    const packed = (Array.isArray(result) ? result : Object.values(result))[0];
    return { filename: packed.filename, files: packed.files.map((file) => file.path) };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
