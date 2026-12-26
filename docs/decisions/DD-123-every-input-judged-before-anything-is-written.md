# DD-123: Every Input Read and Judged Before Anything Is Written

**Status**: Current, 2026-12-13. Found by an attack on the command line of the released
0.1.0; for a patch release. Extends DD-102 (usage errors), DD-107 (the image sync
refuses a clash before it writes), and DD-115 (outputs that would land in one file).

**Context**: The command line had a rule for its options (DD-102) but none for its
files. Each command read a file when it came to it and wrote each output as soon as it
was drawn, with `writeFileSync` over the old file. Commands a person can paste showed
what that gives:

1. `suiren a.swim -o a.swim` exited 0 and replaced the source with its SVG (also by
   another spelling of the path, or through a symbolic link).
2. A `.swim` file saved in Shift_JIS exited 0 and wrote an SVG of garbled text: Node
   decodes bytes that are not UTF-8 into U+FFFD without a word.
3. A missing input exited 1 with Node's `ENOENT: no such file or directory, open 'x'`,
   in English under `--locale ja`, although the guide promised exit 2 for wrong usage;
   a script in CI could not tell "file missing" from "problem found".
4. `suiren a.swim missing.swim` and `suiren rendr a.swim` (a typo for a command that
   does not exist: a render takes no command word) exited 1 but wrote `a.svg`.
5. `suiren markdown m1.md m2.md` with a broken block in `m2.md` wrote `m1`'s images and
   document; one document whose second block was broken got its first image and link.
6. `-o doc.md` (an existing file as the folder of several drawings), `--dir img` when
   `img` is a file, and an output name longer than the file system takes each printed
   a `node:fs` stack trace.
7. `suiren markdown a.swim` exited 0 with "0 diagrams, unchanged".
8. A document named `手順.md` named its images `--1.svg`; `-o x.svg -o y.svg` kept the
   last silently; `-w --check` kept watching.

Reading the order of the writes showed more. A render wrote each file as soon as it was
drawn, so a failure later in the run left the earlier ones. The image sync wrote each
document's images and then the document, document by document. And `writeFileSync`
truncates a file before it writes: an interruption or a full disk while a Markdown
document was rewritten could leave the person's document empty or cut short, the worst
loss the command could cause.

**Decision**: one rule for every command: **every input is read and judged before
anything is written, and a run that fails writes nothing.**

- **Reading.** Every input of a run (the rules file of `policy` included) is read
  first, as bytes, and decoded as UTF-8 with a decoder that refuses what is not UTF-8.
  A byte order mark is kept in the text and CRLF line ends are read as before. A file
  that is not there, a folder, a file that cannot be read, and text that is not UTF-8
  are reported by name (for an encoding, with the line of the first byte that is not
  UTF-8), and the run stops before it draws or checks anything, also under `--json`
  (the kind `unreadable` of `check --json` is gone: such a run prints no report). A
  missing input with no folder and no extension (`rendr`) also names the commands.
- **Judging.** Before anything is written: an output that is the same file as an input
  of the run is refused, whatever its spelling, by its device and inode (a link, `..`,
  the case of a file system that ignores it); the one exception is the Markdown
  document that the image sync rewrites on purpose. Also refused: a folder where a file
  is wanted, a file where `--out` or `--dir` names a folder, a path the file system
  refuses (a name too long, a file in the middle of the path), and an output without
  permission to write. `markdown` takes Markdown files (`.md`, `.markdown`; the other
  commands read `.markdown` as Markdown too). `--out` and `--dir` may be given once, and
  `--check` does not go with `--watch`.
- **Drawing.** Every drawing of a run is made before any is written. An error in one
  diagram or one block of any document writes nothing at all and says so ("Nothing was
  written."); under `--check` the other outputs are still compared and named when out
  of date, as before.
- **Writing.** The outputs that change are written beside their places under temporary
  names (`.suiren-<process>-<n>.tmp`, in the target's own folder, so the rename stays on
  one file system), and when all are written they are renamed into place, images before
  the documents that link to them. A failure while writing removes the temporary files
  and the folders made for them, and nothing has changed. The name of each target is
  asked of the file system once its folder exists, so a name too long is found before
  any rename. A file keeps its mode bits; a symbolic link to an output is written
  through, as `writeFileSync` did. A file with the content already is not touched.
- **Messages.** One line each, never a stack trace for what a person can cause; as a
  last net, the program prints a system error (one with a `code`) in a line and exits
  2, while a fault of the program itself keeps its trace. What is said about the files
  of a run follows `--locale` (new entries of `CliWording`); the lines `wrote`,
  `unchanged`, `out of date`, and the usage errors stay English (DD-106).
- **Exit codes**, the same for every command:
  - `0`: success.
  - `1`: a problem found in what was read: an error in a diagram, a warning of
    `check` (a note with `--strict`), a rule violated or unchecked, an output out of
    date under `--check`, a rules file that is not JSON, a clash of image names.
  - `2`: the command could not do what it was asked: wrong usage, an input that is
    not there, is a folder, cannot be read, or is not UTF-8 text, and an output that
    cannot be written.
- **Text that is not UTF-8 is `2`**, wrong usage, and not a code of its own: the
  command read no diagram, so it found no problem in one; it is fixed by what the
  command is given (save the file as UTF-8), as a missing file is; and a script needs
  to tell only "the diagrams have a problem" (`1`) from "the command did not do its
  work" (`2`). A fourth code would be one more for every script to learn, for no
  decision a script makes differently.
- **What files alone can promise.** A rename replaces a file whole (POSIX, and Windows
  through Node's replacing rename), so no file is ever left half written, and a failure
  before the renames (a full disk, a refused name, a permission) leaves every file as
  it was. Several files cannot be replaced in one step without a journal: if the system
  fails between two renames, or the process is killed then, the files renamed so far
  are new (each told by its `wrote` line) and the others old; a kill while the
  temporary files are written leaves them behind under their recognisable names. A
  file with several hard links becomes a new file, and its other links keep the old
  content. Permissions checked before the writing can change before it (a race with
  another program); the writing then fails as above, with nothing changed.
- **Names of images** (fault 8): the name prefix of a document's unnamed blocks drops
  the dashes at its start, so `手順.md` gives `diagram-1.svg` and `-v2.md` gives
  `v2-1.svg`; a name that would now meet another is refused by the clash check of
  DD-107.

**Note, 2026-12-25 (a temporary name that is taken)**: a killed run leaves its temporary
files, and in a container the process number comes again. The next run then met its own
temporary name, failed with "cannot be written" for the output, and its clean-up removed
the file, which it had not made. Now the number in the name goes up until a name is free,
1000 names at most for one file, then the run fails as for any other error; what has a
taken name is left alone, and the clean-up removes only the files that this run made. All
commands that write (a render, `markdown`, `ids --write`, `diff --out`) share this
(`writeOutputs`). Files that a killed run left are not removed by later runs: nothing
tells them from those of a run still going on.

**Alternatives considered**:
- Going on with the other inputs when one cannot be read, as `check` and `scenarios`
  did: their output then depends on which files happen to be there, and a status of 1
  hid the missing file among the findings.
- A code of its own for damaged input (3): see above.
- Writing each file in place and restoring the earlier ones on a failure: a restore can
  fail too, and an interruption between the two leaves both states mixed with no trace.
- A journal file to roll a half-done run forward or back: state of its own beside the
  person's files, for a window that only a crash of the system opens.
- Deciding Markdown by the content (any file with swimlane blocks): `suiren markdown
  a.swim` would still answer "0 diagrams", and the other commands decide by the name.
- Last one wins for a repeated `--out`, as many tools do: an output in an unexpected
  place is the silent fault this decision removes. The options that only shape a
  drawing keep the last value, as before.
- Watching with `--check`: a check in CI that never ends; the two are refused together.

**Consequences**: A run that a script depended on can change its status; the changelog
lists each (a missing input 1 → 2 in every command, and the others). A run with one
broken diagram no longer updates the others: fix it and run again. Temporary files
appear for a moment beside the outputs. `differs` compares bytes, so an output file
that is not UTF-8 is written again rather than compared as text.

**Verification**: `test/cli.test.js`, "every input read and judged before anything is
written": each fault as the commands a person types (run as a program in a temporary
folder), with every file under the folder compared byte for byte before and after a run
that must write nothing; what held before (a byte order mark and CRLF, `-o` making its
folders, a rerun that changes no byte, a link written through, a file's mode kept,
`--check` naming what is out of date, no temporary file left). `test/locale.test.js`:
the new messages in Japanese, in the voice of DD-120. The tests that pinned the old
statuses (`ENOENT` with 1, `unreadable` in JSON, the other images of a document written
beside a broken block) are changed to the new rule.
