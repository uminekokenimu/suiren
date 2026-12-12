# DD-122: A Playground on GitHub Pages

**Status**: Current, 2026-12-12. Was TODO 10 ("a playground on GitHub Pages"). Extends DD-025 (the
visual check in Chromium) with a check of the site.

**Context**: Trying the language needed Node.js, a clone, and a build, or a local web
server for `examples/browser-example.html` (modules do not load from `file://`). That
page already is an editor beside the drawing that runs entirely in the browser. Served
as a site, it lets anyone try suiren without installing anything. A page that takes
text from strangers and draws it is also a place where the text could be sent
somewhere, or where a page could load something from elsewhere; a reader should not
have to take the site's word that it does neither.

**Decision**:

1. **One page, one source.** The site is `examples/browser-example.html` itself, served
   at `https://uminekokenimu.github.io/suiren/`; no copy is kept by hand. Its script is
   a module file beside it (`examples/browser-example.js`), and its samples are a module
   of their own (`examples/browser-samples.js`), so that the tests read the very samples
   that the page offers. `tools/pages.mjs <outdir>` assembles the site from the built
   `dist/`: the page as `index.html`; the modules its scripts import, followed through
   their imports, and nothing else (no Node-only module, no other file of the tree),
   each with its import paths adjusted to its place in the site (`examples/` at the
   top, `dist/` as it is); and, in place of the footer's paragraph `id="stamp"`, the
   version of the package and the commit (with its branch) it was built from. The tool
   refuses a page whose policy lacks the rules of item 3, an inline script, an import it
   cannot serve, and a folder that is not empty. The local example keeps its own footer,
   which says that it carries no stamp.
2. **Deployment.** `.github/workflows/pages.yml` runs on every push to `main` and by
   hand: a job `build` (`contents: read`) runs `npm ci`, `npm run build`, the tool, and
   `actions/upload-pages-artifact`; a job `deploy` (`pages: write`, `id-token: write`,
   environment `github-pages` with the site's URL) runs `actions/deploy-pages`. The
   workflow gives no permission by default, and one `concurrency` group without
   cancelling keeps one deployment at a time: a newer push waits, a running deployment
   is never cut off. The site shows `main`, not the last release; the stamp says which
   commit. The repository's Pages setting must be set once: Source, GitHub Actions.
3. **Nothing leaves the browser, and the browser enforces it.** The page carries, before
   any script, the policy
   `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'`
   in a `meta` tag (a site on GitHub Pages cannot set headers). No connection of
   any kind; scripts only from the site, as files (no inline script, so no hash to keep
   in step); no font, image, frame, or style from anywhere else. Inline styles are
   allowed because the drawing brings its own (`<style>` in the SVG, `style` attributes
   of the scroll box, DD-037, DD-114); `blob:` images because the PNG download draws the
   SVG as an image on a canvas. The window that "Print / Save as PDF" opens inherits the
   policy. The same policy holds for the local example, which is the same page.
4. **Left out on purpose: a diagram loaded from the URL** (a link that carries a
   source). The page draws only what its reader types or picks from its samples. A link
   that carries a source would draw someone else's text in the reader's browser, under
   the site's name; the drawing escapes its text, but what such a link may hold, how
   long it may be, and how the reader is told whose text it is are questions of their
   own. It can come later as a decision of its own.

What a first visitor gets, in the page itself: a short header (what this is, links to
the README and the guide on GitHub, and that nothing is sent anywhere); three samples
(an order with a data store and a document, an expense claim in Japanese with phases and
a loop back, a release with horizontal lanes and parallel work), each with lanes and a
decision with labelled answers; drawing a moment after typing stops, besides the Render
button; a syntax error above the drawing with its line and column, the editor marked
invalid, and the last good drawing kept; one column on a narrow screen (the editor above
the drawing, no sideways scroll of the page at 375 px) and the page's colors in a dark
scheme. Every control of the earlier page stays (theme, the five options, SVG and PNG
downloads, printing, the report of a clicked step or arrow).

**Considered and not done**:
- A copy of the page for the site, kept beside the example: two pages that drift apart.
- The script inline, allowed by its hash in the policy: the hash must follow every edit
  of the script, and the tool or a test would have to write it; a file needs nothing.
- A `<base>` element or an import map to reach `../dist/` from the site: `base-uri
  'none'` refuses the first, and an import map is an inline script; adjusting the paths
  while copying is simpler.
- Bundling the modules into one file: a build step and a tool of its own, for a site of
  some thirty small modules that the browser caches.
- Deploying the last release instead of `main`: the playground would lag behind the
  documents on `main` that it links to.
- A diagram in the URL: item 4.

**Consequences**: The site follows `main` within minutes of a merge. The page under the
policy cannot load a font, a picture, or a style from elsewhere; a change that needs one
must change the policy and its test, in sight. The drawing runs on the visitor's
machine, so a very large source takes the time it takes there.

**Verification**:
- `test/pages.test.js` (fast tier): the tool assembles the site into a temporary folder;
  the files are exactly the page and what it imports, followed through; every import
  resolves inside the site; no file imports a `node:` module; the core loads from the
  site alone; the policy has the rules above and the page has no inline script and no
  outside resource; the page differs from the example only in its stamp and its script
  path; the stamp names the version, the commit, and the branch that a workflow gives,
  and says that there is no commit in a tree without Git (a downloaded archive); every
  sample parses, draws, and has no finding of `checkDiagram` in English or Japanese.
- `tools/visual-pages.mjs` (part of the visual check, `npm run test:visual`, and of
  `.github/workflows/visual.yml`, which runs when the page or a tool changes; alone:
  `node tools/visual-pages.mjs`): the assembled site served over HTTP on this machine
  under `/suiren/`, in Chromium. The default sample is drawn and the stamp shown; a
  click on a step and on an arrow is reported; a typed error shows its message, line,
  and column and keeps the drawing, and goes away when fixed; Render, the theme, each
  option, both downloads, and printing work; the Japanese sample is drawn; a `fetch`
  is refused by the policy and reported, and nothing else is; at 375 px in a dark
  scheme the editor stands above the drawing and the page does not scroll sideways.
  The console holds no error, no request leaves the site's origin, and nothing reaches
  the network.
