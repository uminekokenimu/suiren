#!/usr/bin/env node
// Checks a release that a maintainer asks for from GitHub's web page (DD-098):
// Actions, Release, "Run workflow" with a version and a commit. The release
// workflow runs it from its own commit, in a clone with the whole history,
// before it creates the tag v<version>; the released commit's files are read
// with git, never checked out, so this tool need not exist in that commit.
//
//   node tools/release-tag.mjs 0.1.0 <commit> origin/main
//
// Checks what a pushed tag is checked for (tools/release-notes.mjs: both
// packages have the version, the changelog has its section) and more: the
// version looks like one, the commit is on the branch, the changelog's
// "Unreleased" is empty there (a release commit has moved its entries into
// the section), and a tag v<version> that already exists points at the same
// commit. Prints "tag=…", "sha=…", and "exists=true|false" for $GITHUB_OUTPUT.
// Exits 1 with a message when a check fails, 2 without exactly three arguments.

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { releaseNotes } from "./release-notes.mjs";

/** A version as package.json gives it: "0.1.0", "1.2.3-rc.1". */
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/**
 * The entries under "## [Unreleased]" of a changelog, trimmed ("" when the
 * section is empty or missing). The section ends at the next "## " heading or
 * at the link definitions at the bottom.
 * @param {string} changelog The text of CHANGELOG.md
 * @returns {string}
 */
export function unreleasedEntries(changelog) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => /^## \[Unreleased\]/i.test(line));
  if (start < 0) return "";
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith("## ") && !/^\[[^\]]+\]:\s/.test(lines[end])) end++;
  return lines.slice(start + 1, end).join("\n").trim();
}

/**
 * Checks a release asked for by version, given the files of its commit.
 * @param {{ version: string, packageVersion: string, extensionVersion: string, changelog: string }} input
 * @returns {string} The tag, "v" plus the version
 * @throws {Error} With a message that says what does not match
 */
export function checkRelease({ version, packageVersion, extensionVersion, changelog }) {
  if (!VERSION.test(version)) {
    throw new Error(`the version "${version}" is not a version such as 0.1.0 (without the v)`);
  }
  const tag = `v${version}`;
  releaseNotes({ tag, packageVersion, extensionVersion, changelog });
  if (unreleasedEntries(changelog) !== "") {
    throw new Error(`CHANGELOG.md at this commit has entries under "Unreleased", so it is not the commit that released ${version}; give the commit whose changelog ends with the section ${version}`);
  }
  return tag;
}

/**
 * Whether the tag of a release is still to be created.
 * @param {string} tag For example "v0.1.0"
 * @param {string | undefined} tagged The commit the tag points at, or undefined when there is no such tag
 * @param {string} sha The commit to release
 * @returns {boolean} true when the tag already points at the commit
 * @throws {Error} When the tag points at another commit
 */
export function tagExists(tag, tagged, sha) {
  if (tagged === undefined) return false;
  if (tagged !== sha) throw new Error(`the tag ${tag} already exists on commit ${tagged}, not on ${sha}; a released tag is never moved`);
  return true;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 3) {
    console.error("Usage: node tools/release-tag.mjs <version, e.g. 0.1.0> <commit> <branch it must be on, e.g. origin/main>");
    process.exit(2);
  }
  const [version, commit, branch] = args;
  const git = (...gitArgs) => {
    const r = spawnSync("git", gitArgs, { encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : undefined;
  };
  try {
    const sha = git("rev-parse", "--verify", "--quiet", `${commit}^{commit}`);
    if (sha === undefined) throw new Error(`no commit ${commit} in this clone`);
    if (spawnSync("git", ["merge-base", "--is-ancestor", sha, branch]).status !== 0) {
      throw new Error(`the commit ${sha} is not on ${branch}; a release is a commit of the main branch`);
    }
    const show = (path) => {
      const text = git("show", `${sha}:${path}`);
      if (text === undefined) throw new Error(`the commit ${sha} has no ${path}`);
      return text;
    };
    const tag = checkRelease({
      version,
      packageVersion: JSON.parse(show("package.json")).version,
      extensionVersion: JSON.parse(show("vscode/package.json")).version,
      changelog: show("CHANGELOG.md"),
    });
    const exists = tagExists(tag, git("rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`), sha);
    process.stdout.write(`tag=${tag}\nsha=${sha}\nexists=${exists}\n`);
  } catch (error) {
    console.error(`release-tag: ${error.message}`);
    process.exit(1);
  }
}
