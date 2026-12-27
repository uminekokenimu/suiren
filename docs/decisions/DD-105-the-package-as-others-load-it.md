# DD-105: The Package as Others Load It

**Status**: Current. Completes item 5 of DD-060 (no source maps in the package). Found
by a review: installed from its
tarball in a project of its own, the package refused `require`, its files named source
maps it does not hold, and it did not tell bundlers that its modules can be dropped.

**Problem**: Every entry of `exports` had only the `import` condition, so
`require("suiren")` failed with `ERR_PACKAGE_PATH_NOT_EXPORTED` even on a Node.js that
can load an ES module with `require` (22.12 and later), and `suiren/package.json` could
not be read. DD-060 took the maps out of the package but left the build writing
`//# sourceMappingURL=` at the end of each `.js` and `.d.ts`, so tools that read maps
(webpack's `source-map-loader`, Vite, Jest's coverage) warned about each missing map. And
without `sideEffects`, a bundler keeps the modules of the difference, the policies or the
scenarios in a page that only calls `render()`.

**Decision**:

1. Each entry is `{ "types", "default" }`: `types` first, so that TypeScript finds the
   declarations under every condition, and `default` for `import` and `require` alike;
   `"./package.json"` is an entry. The package stays ES modules: no CommonJS build. On
   Node.js 22.12 and later `require` gives the module's namespace (with Node's
   `__esModule` beside it where there is a default export, so the plugins are
   `require("suiren/markdown-it").markdownItSuiren` or `.default`), without a warning
   (seen on 22.23). On Node.js 22.0 to 22.11 the same `require` fails with
   `ERR_REQUIRE_ESM` (seen on 22.11.0), and works with `--experimental-require-module`
   and a warning; a dynamic `import` works everywhere. The guide says so where it shows
   loading the package. `engines` stays `>=22.0.0`: `import` is the package's way in, and
   `require` an addition where Node has it.
2. The build writes no source maps: `tsconfig.json` has neither `sourceMap` nor
   `declarationMap`, so `npm run build`, which `prepare` runs before a pack or a publish,
   gives files that refer to nothing. `npm run dev` (watch mode) still writes maps, with
   their comments, for a developer's debugger; the files in `dist/` then refer to maps
   beside them, and the next build (every test run starts with one) drops the comments.
   Stale `.map` files left in `dist/` are never packed (`files` names `dist/*.js` and
   `dist/*.d.ts`). The VS Code extension, which copies `dist/*.js`, loses the same
   dangling comments.
3. `"sideEffects": false`. Every module that an entry reaches, which is every module but
   `cli.js`, only declares things at its top level: imports and exports, functions,
   classes that extend `Error`, and constants (numbers, strings, regular expressions,
   tables, `Set`s, a `WeakMap`, `Symbol`s, objects built from literals). None touches a
   global, the DOM, `process`, a timer, or another module's objects when it is loaded.
   `interactive.ts` touches the DOM only inside `attachInteractions` and the listeners it
   adds; `anchors.ts` imports nothing. `cli.js` reads `process` when loaded and runs when
   it is the program started, but no entry reaches it and `exports` does not name it, so
   no bundler can import it.
4. `test/package.test.js` packs the package once (`npm pack --ignore-scripts`, after the
   build of the test run, from a copy of the tree as told below), unpacks it into a project of its own outside the repository,
   and holds all three: the shape of `exports`; `import` and `require` of each entry in a
   CommonJS project (the same functions, no output on standard error) and of
   `suiren/package.json`; the types under `nodenext` (`.mts` and `.cts`), `node16` (the
   `.mts`; the four `require`s of the `.cts` refused with TS1471, as Node before 22.12
   refuses them) and `bundler`, without `@types/node`; no packed file names a map it
   lacks, and no map is packed; `sideEffects` is `false`, the entries reach every module
   but `cli.js` and never `cli.js`, every line at a module's left margin begins a
   declaration, and importing every module in a fresh Node.js, with getters on 37
   globals a module could act through (`window`, `document`, `addEventListener`, timers,
   `fetch`, `console`, `process` and others, read under `typeof` too) and the
   properties of 22 built-ins compared before and after, touches and changes nothing. Two
   modules made to act (one under `typeof document`, one adding to `Array.prototype`)
   show that this check sees what it looks for. It packs from a copy of the tree
   (`test/pack.js`, also used by the guide's test in `test/llms.test.js`): npm 10, which
   comes with Node.js 22, runs `prepare`, and so the build, in a folder it packs in spite
   of `--ignore-scripts` (its pacote 19 drops the option; npm 11 keeps it), and that
   build rewrote `dist/` while other test files loaded it. The copy holds the files at the
   top of the tree, the folders that `files` names (`dist/` as the test run built it),
   `src/`, and a link to `node_modules`, so npm 10's build runs there; its tarball is the
   same, file for file, as a real `npm pack` of the tree. Both tests fail when `dist/`
   of the tree changes while they pack (names, sizes and times of its files).

**Alternatives considered**:
- Shipping the maps with `src/` so that a debugger and "go to definition" land in the
  TypeScript → 680 kB of maps and 730 kB of sources, the unpacked package 2.6 times as
  large, for code that the unminified `dist/`, with its comments and the TSDoc of
  each `.d.ts`, already shows nearly as written. DD-060 weighed the same and left them
  out
- Maps with the sources inlined (`inlineSources`) → the same weight inside the maps, and
  declaration maps cannot inline theirs
- A second configuration (`tsconfig.build.json`) for the package only, keeping maps in
  `npm run build` → the test tier builds with `npm run build`, so the packed test would
  check files that are not what a publish packs, or build again while other test files
  read `dist/`
- A CommonJS build beside the ES modules → two copies of every module (and a class such
  as `SwimlaneProcessingError` that `instanceof` tells apart when both are loaded) for
  Node versions that are months from their end of life
- `"sideEffects": ["./dist/cli.js"]` → true to the letter, but no bundler can reach
  `cli.js`, and the plain `false` is what bundlers and readers know
- An `import` condition beside `default` → the same file for both; one condition less to
  keep in step

**Rationale**: A library is judged where it is installed, not in its repository: the
test looks at the tarball as a stranger's project sees it, so a file left out of
`files`, an entry without its types, or a module that starts to act on import fails
before a release.

**Note, 2026-12-27**: the modules of the policies and the scenarios were removed ([DD-135](DD-135-rules-and-scenarios-leave.md)).
