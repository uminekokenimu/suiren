# DD-161: An Output Stays Inside the Folder Where It Is Named

**Status**: Current (2026-12-30). Extends DD-123 (every input read and judged before
anything is written); replaces its sentence "a symbolic link to an output is written
through".

**Context**: DD-123 kept writing through a symbolic link, because a person who links an
output somewhere wants the file there to change. But the links of a folder are not
always the person's own. A repository can hold `diagrams/flow.svg` as a link to
`../../.profile`, or `diagrams` as a link to a folder outside; git keeps both.
`suiren markdown README.md` in a clone then replaced the file outside with an SVG and
named only `diagrams/flow.svg` in its output. Running the command on a clone is ordinary
use, and nothing told the person what was written.

The same place could hold something that is no file. `--check` compares each output with
what is there, by reading it: a link to `/dev/zero` was read until memory ended, and a
pipe was waited on for ever. `--check` is what a job in CI runs on a pull request.

**Decision**:

1. **An output is written only inside the folder where it is named.** That folder is:
   for `markdown`, the folder of the document, for its images and for the document
   itself (with `--dir ../img`, for the images, the folder above the document that the
   `..` climbs to); for a render, `diff --out`, and `ids --write`, the folder of the
   output's path as the command line gives it, which is the folder of the source, the
   folder that `--out` names, or the folder of the file that `--out` names.
2. **Both are taken as they really are.** The folder's links are resolved: a folder
   that the command line itself names through a link is the folder it leads to. The
   output's links are resolved too: a link at the file, a link at any folder between,
   a link to a link, and a link whose target is not there (where the target would be,
   through its own links). For a path that is not there, the real path of the nearest
   folder that is there decides. The place of the file itself must lie inside as well,
   since a new file, or a file in place of a link to nothing, appears there.
3. **Outside is refused.** The output is named with its real target and the real
   folder, as a problem of the output (DD-123): exit 2, "Nothing was written.", and no
   file of the run is written, since every output is judged before the first write.
   It is refused under `--check` too: a check that passed where the run would refuse
   would say that the outputs are in order.
4. **A link that stays inside is written through**, as before: the file it leads to
   gets the content, and a link to nothing is replaced by the file.
5. **Only a regular file is compared and replaced.** A device, a pipe, or a socket at
   an output's place is refused before it is read, under `--check` too, and the
   comparison looks at the size before it reads.
6. **An input that is a link is still read.** `suiren check x.swim` reads the file that
   `x.swim` leads to, and an error quotes its text. The command was given that name; the
   guide says what follows for a job whose log others read.

**Alternatives**:

- *A flag that allows links to outside.* Not added. No test and no document of the
  tool needs one, the folder that the command line names may itself be a link (point 2),
  and a flag would be one more thing that a pasted command can carry.
- *Never follow a link: replace it by a file.* It breaks links inside a repository that
  people set on purpose (one image shown under two names), and it does nothing against
  a folder that is a link.
- *Only tell where the file really went.* The file is destroyed by then.

**Consequences**: A person whose output is a link to another folder (`-o shown.svg`
where `shown.svg` leads to `../site/a.svg`, or a `README.md` that is a link to a file in
another folder) is refused now, and names the real file or folder instead. A check in CI
that passed over such a link exits with 2.

**Left open**: The judging and the writing are two steps. A program that puts a link in
place between them is followed; closing that needs calls that Node does not offer on
every system. Hard links are not links in this sense: a file with several becomes a new
file (DD-123). Junctions of Windows and file systems that ignore case were not tried.

**Verification**: `test/outputs.test.js` runs the program in a temporary folder with a
folder beside it and compares every file under both before and after: a link at the
image, at the image folder, a link to a link, links to nothing (outside, through
folders that are not there, inside), a link that stays inside, `--dir ../img`, a
document that is a link, a render with and without `--out`, `diff`, `ids --write`, a
second output of the same run, each also under `--check` where the command has it; a
folder named through a link; a pipe and a link to `/dev/zero` at an output's place,
with a time limit. `test/cli.test.js` keeps what DD-123 pinned.
