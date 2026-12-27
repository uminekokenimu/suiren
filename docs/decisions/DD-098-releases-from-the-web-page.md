# DD-098: Releases from GitHub's Web Page

**Status**: Current. Extends DD-077. A release needed `git push origin
v<version>`, and so a terminal at hand.

**Decision**:
1. **A second way in: "Run workflow" on the release workflow** (`workflow_dispatch` in
   `.github/workflows/release.yml`), with three inputs: the version (`0.1.0`, without the
   `v`), the commit to release, and a dry run, ticked by default, that checks and builds
   everything but creates no tag and publishes nothing (it writes the notes and the two
   files into the run's summary). A pushed tag works as before.
2. **The commit's default is the head of the branch the workflow is run from**, the
   commit that a release's pull request leaves on `main` when nothing is merged after
   it. A later head is refused by a check the tag path does not need: the released
   commit's changelog has nothing under "Unreleased" (DD-077 moves every entry into the
   version's section).
3. **A job `tag` checks and creates the tag** (`tools/release-tag.mjs`): the version
   looks like one, the commit is on the default branch, both packages there have the
   version and the changelog its section (the function of `tools/release-notes.mjs`
   that a pushed tag is checked with), "Unreleased" is empty, and a tag `v<version>` that
   exists already points at the commit (it is kept, so a failed release can be run
   again; on another commit the job stops). The files of the released commit are read
   with `git show` from a clone of the workflow's own commit with the whole history, so
   the check is today's, and the released commit need not hold it. The tag is created
   through the REST API with the workflow's token, only when it is missing and not in a
   dry run.
4. **One job `release` for both ways**: the steps that a pushed tag ran (notes and the
   check of the tag, `npm ci`, the fast tier, the extension, `npm pack`, `gh release
   create`) stand once; on the button they take the tag and the commit from the job
   `tag`, on a pushed tag the tag's own name and checkout. A tag created with the
   workflow's token starts no other workflow, so the button's run must release by
   itself, and nothing is released twice. These steps run the released commit's own
   scripts, as a pushed tag does; they exist in the commit of the first version.
5. **Least permissions**: none for the workflow; `contents: write` for the job `tag`
   (to create the tag) and for the job `release` (to create the release, as before). The
   check's checkout keeps no credentials; inputs reach the shell through environment
   variables, never written into a script.

**Alternatives considered**:
- A copy of the release steps in a second workflow → two lists that drift; a reusable
  workflow or a composite action → a second file and inputs for what `needs` and two
  expressions do
- The commit as a required input with no default → safe too, but a hash to type on a
  phone for every release; the check of "Unreleased" refuses the wrong default instead
- The tag and the release in one step (`gh release create --target <sha>`) → the tag
  would not exist while the build runs, and the release would be made in a way that the
  tag path does not use
- Building before the tag is created, so that a failing test leaves no tag → the job
  `release` would differ between the two ways; the dry run finds a failing build first,
  and a tag left by a failure is kept and released by the next run
- Running the check from the released commit → a later check could not be used on an older
  commit
- A personal access token, so that the tag starts the tag workflow → a secret to keep and
  renew for what one job does with the workflow's own token

**Verification**: `test/release.test.js` holds the functions of `tools/release-tag.mjs`,
its command line on a git repository made by the test (a later head refused, a commit
off the branch, an unknown commit, an annotated tag as the commit, a tag kept on its
commit and refused on another, the usage), and the workflow's text (the inputs and
their defaults, the permissions, the check before the tag, the dry run, one set of
release steps). Each test was seen failing with the code or line it guards changed (21
changes). The YAML was parsed (PyYAML) and passed `actionlint` 1.7.7 (built from source
outside the project; without shellcheck, so the shell of the steps was not linted). The
release job's steps were run on the files of a tagged commit (`git archive`) on Node 22,
up to `npm pack`: the notes, the tests, the extension's `.vsix` and the package's `.tgz`.

**Not tried**: the workflow itself, which cannot run outside GitHub: the inputs on GitHub's form,
the expressions on GitHub's runner (the job `release` after a skipped job `tag` on a
pushed tag, the empty `ref` that keeps the tag's checkout), the creation of the tag
through the API with the workflow's token (GitHub may refuse a token without the
`workflows` permission a ref on a commit whose workflow files differ from `main`'s; the
way back is to push the tag from a terminal), and the
release from a tag made that way. The first run is a dry run; the steps are in
[CONTRIBUTING.md](../../CONTRIBUTING.md#releasing-without-a-terminal).

**Note, 2026-12-27**: points 4 and 5 give one job `release` for both ways. Its steps are those of two jobs,
`build` (`contents: read`) and `publish` (`contents: write`), which a pushed tag and the button both run
(DD-153). The dry run's summary is written by `publish`.
