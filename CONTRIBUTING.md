# Contributing

How a change gets into suiren. The diagram below is written in suiren's own DSL in this
file and rendered by suiren's own command line (`npm run examples` updates it; CI checks
it with `--check`).

<!-- suiren:begin workflow -->
![Development workflow](docs/diagrams/workflow.svg)
<!-- suiren:end -->

<details>
<summary>Diagram source</summary>

```swimlane workflow
# Development workflow
OW = Maintainer
DV = Developer (person or AI agent)
CI = GitHub Actions
OW: (Issue or TODO item) --> DV: Branch from main --> DV: Change code, tests, and docs --> DV: <Local checks pass?>
DV: <Local checks pass?> --no--> DV: Change code, tests, and docs
DV: <Local checks pass?> --yes--> DV: Commit and push --> DV: [/Pull request/] --> CI: [= Checks =]
CI: [= Checks =] --> CI: Fast tests on Node 22, 24, and 26 --> CI: [= Results =]
CI: [= Checks =] --> CI: Coverage and fresh examples --> CI: [= Results =]
CI: [= Checks =] --> CI: Visual check (if drawings change) --> CI: [= Results =]
CI: [= Checks =] --> CI: Heavy tests (if layout or router change) --> CI: [= Results =]
CI: [= Results =] --> DV: <CI green?>
DV: <CI green?> --no--> DV: Fix the cause --> DV: Commit and push
DV: <CI green?> --yes--> OW: <Approve?>
OW: <Approve?> --changes--> DV: Fix the cause
OW: <Approve?> --yes--> OW: Merge --> OW: ((Done))
```

</details>

## Bugs and proposals

A bug or a wish starts as an issue: the templates ask for what a fix needs (the smallest
source that shows it, how it was run, the versions). A security problem is reported in
private ([SECURITY.md](SECURITY.md)). A change answers an issue or a row of
[docs/TODO.md](docs/TODO.md) and reaches `main` only through a pull request with green
CI; nothing is pushed to `main` directly.

## Steps

1. **Pick the work** from an issue or from [docs/TODO.md](docs/TODO.md), and branch from
   the latest `main`.
2. **Change code, tests, and documents together.** [docs/README.md](docs/README.md)
   says which document covers what. A design
   decision gets its own file in `docs/decisions/` and a row in
   [docs/DECISIONS.md](docs/DECISIONS.md). A finished task is deleted from `TODO.md`.
3. **Run the local checks:**

   ```sh
   npm test               # fast tier (about 45 s on four cores): unit, property, fan-in, golden, boundary, docs
   npm run examples       # regenerate samples, the gallery, and Markdown diagrams; commit them
   npm run test:visual    # after drawing changes: every sample in Chromium, text must fit, no network
   npm run test:heavy     # after layout or router changes: 1000 parts, 400 random diagrams
   npm run examples:large # after layout or router changes: the large samples (about 10 s)
   ```

4. **Open a pull request.** CI always runs the fast tier on Node 22, 24, and 26, coverage (95%
   lines, 90% branches), and the freshness of the generated files. The visual check runs
   when something drawn may change (`src/`, `examples/`, `tools/` but its release scripts,
   `vscode/`, the package files, the playground's fixed links, its own workflow file); the
   heavy tier runs for every change of `src/`, of the package files, and of the tests and
   samples it reads, every Monday, and on demand ("Run workflow" in the Actions tab).
   Documentation-only changes take about a minute.
5. **Keep CI green**: fix the cause of a failure, never skip a test.
6. **A maintainer reviews and merges.**

Rules: no runtime dependencies; documents and code comments in English; Japanese text
must work everywhere. The Japanese edition for readers (`README.ja.md`, `docs/ja/`)
follows the English: a change of `README.md` changes `README.ja.md` too, and
`test/readme-ja.test.js` compares their headings, commands, and links.

## The playground

The playground at <https://uminekokenimu.github.io/suiren/> is
`examples/browser-example.html` (with its script `browser-example.js`, its samples
`browser-samples.js`, `browser-ai.js` for the button **Copy for AI**,
`browser-check.js` for the check and the comparison, and `browser-share.js` for the
links that hold a diagram), so a change to
the page changes the site (DD-122). The guide that the button copies, `browser-guide.js`,
is made from `docs/llms.txt` by `node tools/ai-guide.mjs` (part of `npm run examples`):
run it after a change of the guide (DD-158). The two versions that **Compare** loads as its
sample, `browser-pair.js`, are made from `examples/diff/` by `node tools/sample-pair.mjs`,
in the same way (DD-159). The fixed links in `test/playground-links.js` tell when a change
would break the links made so far; the page promises nobody that a link opens later (DD-160).
`tools/pages.mjs` assembles the site from the built `dist/`: the page as `index.html`,
exactly the modules it imports, and the version and the commit in its footer.

```sh
npm run build && node tools/pages.mjs _site   # the site in _site/ (a new or empty folder)
node tools/visual-pages.mjs --shots out/      # it in Chromium, with three pictures (also part of npm run test:visual)
node tools/visual-pages.mjs --links-in firefox   # its links alone, in firefox, webkit, or chromium
```

The links must open in every browser, so the visual check on GitHub opens them in Firefox and
WebKit too. To do the same on your machine, install the engine once:
`npx playwright-core install firefox` (or `webkit`).

The workflow `.github/workflows/pages.yml` builds and deploys it on every push to
`main`, and by hand (**Actions**, **Pages**, **Run workflow**); one deployment runs at a
time. It needs one setting, once: **Settings**, **Pages**, **Source**: **GitHub
Actions**. Until then the job `deploy` fails and nothing is published. The page's
Content-Security-Policy allows no connection and nothing from elsewhere; a change that
needs more changes the policy and `test/pages.test.js` in the same pull request.

## Releasing

A release is a tag `v<version>` on `main`; a maintainer pushes it (DD-077), or has the
release workflow create it from GitHub's web page (DD-098).

1. In the pull request that ends the release: give both packages the new version
   (`npm version X.Y.Z --no-git-tag-version`, which also updates `package-lock.json`,
   and `"version"` in `vscode/package.json`; `X.Y.Z`, here and below, is the version of
   `package.json`), put it into every command of the documents
   that names a release (the test names the ones left behind) and into the last section
   of [docs/COMPARISON.md](docs/COMPARISON.md), and turn `## [Unreleased]` in
   [CHANGELOG.md](CHANGELOG.md) into `## [X.Y.Z] - YYYY-MM-DD` with a new empty
   `## [Unreleased]` above it and the links at the bottom updated. The fast tests fail
   while the two versions, the newest section of the changelog, and those commands differ.
2. A maintainer merges it and pushes the tag:
   `git fetch origin && git tag vX.Y.Z origin/main && git push origin vX.Y.Z`.
3. The workflow `.github/workflows/release.yml` does the rest: its job `build` checks
   the tag against both versions and the changelog (`node tools/release-notes.mjs vX.Y.Z`
   locally), runs the fast tests and packs; its job `publish` creates the GitHub release
   with the section of the changelog as its notes and the extension (`.vsix`) and the
   package tarball attached. Only `publish` may write the repository, and it runs no code
   of the repository or of a package (DD-153). A tag that does not match stops the run
   before anything is created; delete the tag (`git push origin :vX.Y.Z`), fix, and push
   it again.

The packer of the extension has its own lock file. To raise its version, edit
`tools/packer/package.json`, run `npm install --package-lock-only --ignore-scripts` in
`tools/packer/`, and commit both files.

### Releasing without a terminal

On GitHub: **Actions**, **Release**, **Run workflow**, with "Use workflow from" left on
`main` and three inputs:

- **Version**: the version without the `v`, such as `0.2.0`.
- **Commit**: the commit to release (a short hash is enough). Empty
  means the head of `main`, which is right only when nothing was merged after the
  release's pull request; otherwise the check refuses it (see below).
- **Dry run**: ticked by default. A dry run checks and builds everything, and shows the
  notes and the two files in the run's summary, but creates no tag and publishes nothing.

The job `tag` runs `tools/release-tag.mjs` from the workflow's own commit (the released
commit need not have it): the commit is on `main`, both packages there have the version,
the changelog there has its section and nothing under "Unreleased", and a tag
`v<version>` that already exists points at that commit. Without the dry run it then
creates the tag (or keeps the one already there) and the jobs `build` and `publish`
run the very steps that a pushed tag runs, on that commit. A tag created by the workflow starts no
other run, so nothing is released twice. If the release fails after the tag was created,
run the workflow again with the same inputs: the tag is kept and the release is tried
again.

**Before the real run, a dry run.** All three jobs should pass, and before the dry run is
cleared, check in the summary of the job `publish` and in the logs:

- the heading shows the full hash of the commit to release, not another head;
- the two files are listed, `suiren-<version>.tgz` and `suiren-swimlane-<version>.vsix`,
  of plausible sizes (for 0.1.0 about 277 kB each);
- the notes begin with the entries of that version, and nothing of "Unreleased";
- the log of the job `tag` printed `exists=false`;
- under **Code**, **Tags**, no tag of that version exists yet.

Then run it again with the same inputs and **Dry run** cleared: the tag appears on the
commit, and **Releases** shows the version with its notes and the two files.

**Where GitHub refuses the workflow the tag**: the dry run can pass and the real run stop
at "Create the tag" with "Resource not accessible by integration (HTTP 403)", although
the job has `contents: write`. This happens when the commit is older than the workflow:
GitHub gives a workflow's token no tag on a commit whose workflow files differ from those
of `main`. Nothing is created then. A tag made by hand starts the workflow of the tagged
commit by itself, and without a terminal it is made on the web page:

1. Open `https://github.com/uminekokenimu/suiren/tree/<commit>` and create a branch there
   with the branch switcher (such as `release-<version>`).
2. **Releases**, **Draft a new release**: the tag `v<version>` ("Create new tag on
   publish"), that branch as the target, any title; **Publish release**.
3. Delete that release at once; the tag stays. The run that the tag started makes the
   release itself, with the notes and the two files, and it fails at its last step while
   another release of the tag exists. If the release was deleted too late, run the button
   again with the same inputs: it keeps the tag and makes the release.
4. Delete the branch.

At a terminal the same is
`git fetch origin && git tag v<version> <commit> && git push origin v<version>`.
