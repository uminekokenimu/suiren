# DD-166: The Packer Matches File Patterns With a Corrected Version

**Status**: Current (2026-12-30). Extends DD-153 (the packer and its lock file) and DD-060 (upkeep).

**Context**: The packer of the VS Code extension (`@vscode/vsce` 4.1.1, the newest release, in
`tools/packer/`) asks for `minimatch` `^10.2.6`. Two advisories of moderate severity name that matcher
up to 11.0.7: a pattern built to that end can take very long to match, and an escaped pattern can match
more or less than the text it was made from. The packer matches only the patterns of this repository
(`vscode/.vscodeignore`) against this repository's files, in the release workflow and on a
contributor's machine, so nobody outside can hand it a pattern. The
package and the extension that users install hold neither the packer nor the matcher (DD-001). What
remained was a standing warning on the repository, and a warning that is always there hides the next
one.

**Decision**:

1. **The matcher is raised by an override.** `tools/packer/package.json` holds
   `"overrides": { "minimatch": "^11.0.8" }`, and the lock file was made anew as DD-153 says. The lock
   file now holds a version past both advisories, and `npm audit` in `tools/packer/` finds nothing.
2. **The extension is the same.** Packed with the raised matcher, the extension holds the same 77
   files with the same contents as the released 0.4.2.
3. **The override is temporary.** It goes when a release of the packer asks for such a version
   itself. `test/release.test.js` holds the lock file to 11.0.8 or later, and asks for the override
   only as long as the packer asks for less.

For a user nothing changes, and no version is released for this.

**Alternatives considered**:
- Leave it and dismiss the warning by hand -> it comes back with every scan, and dismissing by habit
  is what makes a real warning easy to miss.
- The packer one major version back, which the audit proposes -> an older packer to quiet a warning
  about a part the newest one still shares.
- Wait for the packer's next release -> no date is known.
