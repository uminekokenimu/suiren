#!/usr/bin/env node
// Prints the release notes of a tag: the section of its version in CHANGELOG.md
// (DD-077). The release workflow runs it before it builds anything, so a tag
// that does not match the versions stops the release.
//
//   node tools/release-notes.mjs v0.1.0
//
// Exits 1 with a message when package.json and vscode/package.json do not both
// have the version, when the tag is not "v" plus that version, or when the
// changelog has no section "## [version]". Exits 2 without exactly one tag.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** A heading of a released version: "## [0.1.0] - 2026-11-21" (not "Unreleased"). */
const RELEASED = /^## \[(\d+\.\d+\.\d+[^\]]*)\]/;

/**
 * The version of the newest released section of a changelog (the first
 * heading after "Unreleased"), or undefined when nothing is released yet.
 * @param {string} changelog The text of CHANGELOG.md
 * @returns {string | undefined}
 */
export function newestRelease(changelog) {
  for (const line of changelog.split(/\r?\n/)) {
    const match = RELEASED.exec(line);
    if (match) return match[1];
  }
  return undefined;
}

/**
 * The text of a version's section, without its heading, or undefined when
 * the changelog has no section for it. The section ends at the next "## "
 * heading or at the link definitions at the bottom ("[0.1.0]: https://…").
 * @param {string} changelog The text of CHANGELOG.md
 * @param {string} version For example "0.1.0"
 * @returns {string | undefined}
 */
export function changelogSection(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => RELEASED.exec(line)?.[1] === version);
  if (start < 0) return undefined;
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith("## ") && !/^\[[^\]]+\]:\s/.test(lines[end])) end++;
  return lines.slice(start + 1, end).join("\n").trim();
}

/**
 * The release notes of a tag, after checking that the tag, both packages,
 * and the changelog agree on one version.
 * @param {{ tag: string, packageVersion: string, extensionVersion: string, changelog: string }} input
 * @returns {string} The section of the version in the changelog
 * @throws {Error} With a message that says what does not match
 */
export function releaseNotes({ tag, packageVersion, extensionVersion, changelog }) {
  if (packageVersion !== extensionVersion) {
    throw new Error(`package.json has version ${packageVersion} but vscode/package.json has ${extensionVersion}; give both the version of the release`);
  }
  if (tag !== `v${packageVersion}`) {
    throw new Error(`the tag ${tag} does not match the version ${packageVersion} of package.json and vscode/package.json; the tag must be v${packageVersion}`);
  }
  const notes = changelogSection(changelog, packageVersion);
  if (notes === undefined) {
    throw new Error(`CHANGELOG.md has no section "## [${packageVersion}] - YYYY-MM-DD"; move the entries of "Unreleased" into one`);
  }
  return notes;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 1) {
    console.error("Usage: node tools/release-notes.mjs <tag, e.g. v0.1.0>");
    process.exit(2);
  }
  const root = fileURLToPath(new URL("..", import.meta.url));
  const read = (path) => readFileSync(resolve(root, path), "utf8");
  try {
    const notes = releaseNotes({
      tag: args[0],
      packageVersion: JSON.parse(read("package.json")).version,
      extensionVersion: JSON.parse(read("vscode/package.json")).version,
      changelog: read("CHANGELOG.md"),
    });
    process.stdout.write(`${notes}\n`);
  } catch (error) {
    console.error(`release-notes: ${error.message}`);
    process.exit(1);
  }
}
