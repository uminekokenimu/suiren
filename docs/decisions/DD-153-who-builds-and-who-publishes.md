# DD-153: Who Builds, Who Publishes, and Where the Packer Comes From

**Status**: Current. Extends DD-077 and DD-098.

**Problem**: One job of the release workflow installed packages, ran the tests, packed the extension and
created the release, so all of that ran with the right to write the repository. The packer of the
extension was fetched by name at that moment (`npx --yes @vscode/vsce@3`) and was in no lock file: what it
and everything it depends on were on that day was decided by the registry, not by the repository. Three
workflows stated no permissions, so they had whatever the repository's setting gives by default.

**Decision**:
1. **Who builds and who publishes.** The job `build` of `release.yml` may only read (`contents: read`, a
   checkout that keeps no credentials). It checks the tag and writes the notes, installs, runs the fast
   tier, packages the extension, packs, and uploads the `.vsix`, the `.tgz` and the notes as one artifact
   of the run. The job `publish` may write (`contents: write`) and runs no code of the repository or of a
   package: no checkout, no Node.js, no npm. It downloads the artifact and creates the release with
   `gh release create --verify-tag`, or lists the files and the notes in a dry run.
2. **The job `tag` of the button writes too** (it creates the tag, DD-098). It installs nothing; the one
   script it runs, `tools/release-tag.mjs`, comes from the workflow's own commit and imports no package.
3. **The packer comes from a lock file of its own.** `tools/packer/package.json` names one exact version of
   `@vscode/vsce`, and `tools/packer/package-lock.json` holds all it depends on. `npm run vscode` installs
   from it with `npm ci --ignore-scripts` and runs the installed program through `node`, so that no shell
   has to find it. To raise the version: edit `tools/packer/package.json`, make the lock file anew
   (in `tools/packer/`: `npm install --package-lock-only --ignore-scripts`), and commit both.
4. **Every workflow says what it may do.** Where all jobs need the same (`ci.yml`, `heavy.yml`,
   `visual.yml`), `contents: read` stands once at the top; where they differ (`release.yml`, `pages.yml`),
   the top gives `{}` and each job names its own. No checkout keeps its credentials, since no job pushes
   with git.
5. **How an action is named.** The actions that GitHub itself publishes (`actions/*`) are named by their
   tag. An action of anyone else is pinned to a commit.

For a maintainer nothing changes: a pushed tag, the button and the dry run are as before. The run shows
the jobs `build` and `publish`, and the dry run's summary is that of `publish`.

**Alternatives considered**:
- The packer as a development dependency of the root → every `npm ci`, of every contributor and every
  workflow, would install its several hundred packages for a command that few run
- An exact version in the `npx` command → the packages it depends on would still be resolved on the day
- One job that drops the right before it installs → permissions are given per job, not per step
- Commits in place of tags for GitHub's own actions → whoever could move such a tag runs the service the
  workflow runs on

**Verification**: `test/release.test.js` holds, on the workflows' text: no job that may write runs `npm`,
`npx` or `node` (but for the script of item 2), the steps and needs of the two jobs, every workflow states
its permissions, and no checkout keeps credentials; no script of `package.json` runs `npx --yes`, and the
packer's version is exact and the one in its lock file.

**Limits**: The tests do not run the workflow, which runs only on GitHub: the artifact from `build` to `publish`,
`publish` after a skipped job `tag`, and `gh release create` without a checkout. A dry run shows the first
two; the last runs only in a real release.
