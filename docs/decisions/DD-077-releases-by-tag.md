# DD-077: Releases by Tag

**Status**: Current. Extended by DD-098: a maintainer can also have the workflow create the tag from GitHub's
web page.

**Problem**: There was no release. The changelog had one section "Unreleased" of 150
lines, so nobody could say what a version contains; `npx github:uminekokenimu/suiren`
always took the latest `main`, so a build or a document that depends on suiren could
not stay on what it was tested with; the VS Code extension existed only for those who
build it. The package is not on npm, so npm cannot carry versions.

**Decision**:
1. **A release is a tag `v<version>` on `main` and the GitHub release made from it.**
   `npx github:uminekokenimu/suiren#v0.1.0` installs exactly that commit (`prepare`
   builds it), and the release holds its notes, the extension (`.vsix`), and the
   package tarball (`npm pack`) for whoever wants a file.
2. **A maintainer pushes the tag.** Everything else is prepared in the pull request:
   both versions (`package.json`, `vscode/package.json`) and a section
   `## [version] - date` in `CHANGELOG.md` (Keep a Changelog), with an empty
   "Unreleased" above it. The date is the day the section was written.
3. **The notes are the section of the changelog** (`tools/release-notes.mjs`, Node
   without dependencies), not text written again for the release.
4. **A workflow does the rest on the tag** (`.github/workflows/release.yml`): it checks
   the tag first (the tool fails when the two versions differ, when the tag is not `v`
   plus the version, or when the changelog has no section for it), then installs, runs
   the fast tier, packages the extension, packs, and creates the release with
   `gh release create`. Only that last step writes; the workflow has `contents: write`
   and no other permission.
5. **The fast tier holds the versions together**: both packages and the newest released
   section of the changelog name one version, so a bump without a section fails before
   the merge, not at the tag.
6. **The documents name the release's package file first** (added after 0.2.1):
   `npx https://github.com/uminekokenimu/suiren/releases/download/v<version>/suiren-<version>.tgz`
   needs no build on the user's machine and is a smaller download; the tag (item 1) is
   the second way. The sample workflow, which may write to the user's repository, runs
   that file and not `main`. The same test holds every such command to the version of
   `package.json`.

**Alternatives considered**:
- The workflow tags and releases by itself after a merge that changes the version (or
  a tool such as release-please opens release pull requests) → a release is a promise
  to users and a decision of a maintainer; a
  bot with the right to push tags and the configuration it needs is more than one
  push of a tag saves
- Publishing to npm as well → not planned; the tarball attached to the release
  is the same file, and `npx github:…#tag` pins without npm
- The Marketplace for the extension → needs a publisher account; the `.vsix`
  on the release installs with `code --install-extension`
- Notes written in the release form by hand, or generated from the commits → a second
  text that drifts from the changelog; commit messages are for developers
- The date of the section set to the day of the tag by the workflow → the workflow
  would change a file that is already merged; a day or two between writing and tagging
  does not matter to a reader
- Checking the versions only in the workflow → a mismatch would be found after the
  merge, when the tag is already pushed; the test finds it in the pull request

**Rationale**: The smallest release that pins a version: one tag, one workflow, and
the changelog as the single text of what changed. The workflow cannot release
something that the tests, the versions, and the changelog do not agree on, and it
fails before it creates anything.

**Verification**: Unit tests of the tool, its refusals, and its command line
(`test/release.test.js`), and the test of the versions, each seen failing with the
code it guards changed. The workflow's YAML was parsed and each of its shell steps
run locally from a copy of the working tree with a tag `v<version>`, except the one that
creates the release.

**Note, 2026-12-27**: point 4 has one job that installs, builds and creates the release. They are two
(DD-153): `build` may only read, and `publish`, which has `contents: write`, checks out and installs
nothing.
