# DD-087: A Command That Prints the Guide

**Status**: Current. Extends DD-082 (the guide for language models) and DD-032 (the
command line).

**Problem**: The guide for language models (`docs/llms.txt`, DD-082) is in the
package, so a model working in a project that installed suiren can read
`node_modules/suiren/docs/llms.txt`. An agent that runs suiren with
`npx github:uminekokenimu/suiren` has no such folder at hand: npx keeps the package in
a cache whose place it does not tell. Agents find out what a tool can do through
`--help`, and the help said nothing about the guide; the agent wrote from what it knew
of other notations, or went looking for the guide on the web.

**Decision** (`cli.ts`):

1. **`suiren guide` prints `docs/llms.txt` to standard output, byte for byte**, and
   exits with 0. It is written as it is (`Io.write`), not as a line: the file's own
   line ends, the last one included, are the output. The command finds the file beside
   its own code (`dist/cli.js` → `../docs/llms.txt`, from `import.meta.url`), so it
   works from any working directory, in the repository and in an installed package;
   `cli.ts` stays the only module that touches files.
2. **The help names it first**, before rendering, since it is where an agent that
   knows nothing should start: "Print the guide to writing diagrams, for language
   models and people: the grammar, the rules, the common mistakes, and how to check
   and fix a diagram (start here)".
3. **A subcommand like `check` and `markdown`**: a file named `guide` is rendered as
   `./guide`. It takes no input files and no options: an argument after it (also `-`)
   or any flag but `--help` and `--version` is a usage error, "guide takes no files
   and no options" with the help, exit 2, as `--json` without `check` and `--out` with
   `markdown` are. `--help` and `--version` answer as for every command; with
   `--watch` the usage error ends the run before anything is watched.
4. **A missing file** (a broken installation, or a copy of `dist/` alone) is reported
   on standard error with its path and the guide's address on GitHub, and the command
   exits with 1, as for an input that cannot be read: `<path>: the guide is missing
   from this installation; read it at
   https://github.com/uminekokenimu/suiren/blob/main/docs/llms.txt`.
5. **Pointers**: the README's row for the guide says that `suiren guide` prints it;
   `docs/GUIDE.md` has the command in its list of commands, in the commands of
   "Running it", and in the section on checking. The guide itself does not name the
   command: a reader of the guide already has it, and its budget (15,849 of 16,000
   characters) is better spent on diagrams. The test that holds the guide's commands to
   the command line now reads the subcommands from the help instead of a list of its
   own, so the guide may name `guide` whenever a line earns its place.

**Also in this change** (found with DD-086, the same fault): the warnings that
`suiren markdown` prints and the errors of `syncMarkdownImages` and `renderMarkdown`
gave a finding in an indented block the column inside the block; they now give the
column of the file, as DD-086 did for `suiren check` (see DD-086). The plugins
(`suiren/markdown-it`, `suiren/remark`) still give the column of the block's source:
they pass `renderSwimlaneHtml` the source and the fence's line only, and the columns
of the document would need a new option of the public API (left open; closed by
DD-093 without one).

**What the tests hold**:
- `test/cli.test.js`: the output is the file exactly, in-process and as a program run
  from another folder (bytes compared); the help's first usage line is the command,
  with what it gives; eight forms with an argument or a flag (`flow.swim`, `-`,
  `--json`, `--strict`, `-o`, `--watch`, `--theme`, `--check`) exit with 2, print
  nothing on standard output, and give the message and the help; `--help` and `-v`
  answer; as a program, `guide --watch` exits with 2 and watches nothing; a file named
  `guide` is rendered as `./guide` while `guide` still prints the guide; a copy of the
  built command line without the document exits with 1, prints nothing, and names the
  path beside the copy and the address, which names the repository's guide; with
  another document beside the copy, that one is printed as it is (CRLF, no last line
  end). The warnings of `suiren markdown` and its errors in an indented block have the
  columns of the file.
- `test/markdown.test.js`: errors of `syncMarkdownImages` and `renderMarkdown` in a
  block under a list item, in a block indented by three with a line indented by one,
  and in a block that is not indented, have the columns of the document;
  `renderSwimlaneHtml` keeps the column of its source.
- `test/docs.test.js`: the commands listed in `docs/GUIDE.md` are those of the help.
- `test/llms.test.js`: the guide names only subcommands of the help, read from it.

**Alternatives considered**:
- A flag, `suiren --guide` → the help lists commands and flags apart, and every flag
  so far changes how a command runs; printing a document is a command of its own,
  which an agent finds among the first lines of the help. A flag would also have to
  say what it does beside a file and the other flags.
- Printing the full syntax (`docs/DSL.md`) → it is not in the package, is about
  twice as long, is written for people with history and design notes, and lacks the
  common mistakes and the loop of checking and fixing; DD-082 made the guide to be
  the page a model reads.
- Printing a URL only (in the help, or as the command's output) → an agent without
  network access, or whose tools do not fetch pages, gets nothing, and the page on
  `main` may differ from the version that runs; the file of the package is the
  version's own guide. The URL stays in the message for a missing file, where nothing
  better is at hand.

**Rationale**: An agent learns a tool from its help and from what the tool prints; one
command among the first lines of the help, which prints the whole guide of the
version that runs, gives it the grammar and the loop of checking before it writes its
first line, with nothing to install or fetch.

**Verification**: 26 changes made on purpose to the built code, the help, and
`docs/GUIDE.md`, each run against the tests it aims at; all 26 seen failing and then
undone: 16 to the command (not a subcommand, printed with a line end of its own or
without its last one, read from the working directory or from the repository, files
or flags taken, the usage error with exit 1 or without the help, the missing file
with exit 2, without its path, without the address, or another address, the help
without the line, with it last, or without what it gives), 2 to `docs/GUIDE.md` (a
command that does not exist, the command left out), 6 to `markdown.ts` (the columns of
the block in `syncMarkdownImages` and in `renderMarkdown`, the fence's indentation or
the line's spaces alone, the spaces of the next line, the document's columns given to
the plugins), and 2 to the warnings of `suiren markdown` (the block's columns, the
block's lines).
