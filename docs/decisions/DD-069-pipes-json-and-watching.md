# DD-069: Pipes, JSON, and Watching on the Command Line

**Status**: Current. Extends DD-032 (the command line) and DD-047 (the check); takes
`suiren check --json` from option A3 of DD-054.

**Problem**: the command line read files and wrote files. It could not stand in a
pipe (a generator's output drawn without a file in between, an editor that hands over
its buffer), its check spoke only to people, and after every edit the command had to
be run again.

**Decision** (`cli.ts`):
1. **`-` is standard input.** `suiren -` draws it to standard output and prints
   nothing else there (warnings and errors go to standard error, named `<stdin>`);
   with `--out` it writes the file as for any input. `suiren check -` checks it. It
   is read once: two `-`, `markdown -`, and `- --watch` are usage errors. The title
   is the default one, since there is no file name to take it from.
2. **`suiren check --json`** prints one JSON array on standard output and nothing on
   standard error: an object per finding with `file`, `line`, `column`, `severity`,
   `kind`, `message`, and `nodes`, as `checkDiagram()` returns them; a parse error is
   an entry with the severity `error` and the kind `parse-error`, a file that cannot
   be read one with the kind `unreadable`. Exit codes are those of the check.
3. **`--watch`** (`-w`) runs the command again for a file whenever that file changes:
   a render, a Markdown sync, or a check, with the same options, for that file only.
   The folder is watched and not the file, because editors save by writing a new file
   over the old one; a file must have been quiet for 100 ms. An error is reported and
   the watching goes on.

**Alternatives considered**:
- A file name such as `/dev/stdin` → not on Windows; `-` is the convention
- JSON as lines, one finding each → an array is one document that every JSON reader
  takes, and a check prints in one go
- Polling files for `--watch` → a second of delay or a busy processor; `fs.watch`
  on the folder serves every platform Node runs on
- A server with live reload → the VS Code preview does that; the command line stays
  a filter and a builder

**Rationale**: Each of the three makes the command line fit where other tools already
are: in a pipe, behind a program that reads JSON, and beside an editor.
