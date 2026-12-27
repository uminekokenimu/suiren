# DD-102: The Help and the Options of Each Command

**Status**: Current. Found by a review.

**Question**: a usage error and `suiren <command> --help` both printed the whole help
of 63 lines, so the reason scrolled away; options that do not apply to a command were
refused by some commands (`--json` on a render, `--cover` on `check`) and silently
ignored by others (`--strict` on a render, `--theme` on `scenarios`, `--horizontal` on
`check`). And `suiren check` ended a file that does not parse with "0 warnings,
0 notes", which reads as clean.

**Decision**:

- **One table of commands** in `cli.ts` (`COMMANDS`): for each command its usage, a few
  lines on what it does, the options that apply to it (with what each does there), and
  one example. The commands that draw (a render, `markdown`, `diff`) take every option
  of a drawing as well. `suiren <command> --help` prints that, about 15 to 20 lines;
  `suiren --help` lists the commands in one line each and every option, and names the
  help of each command.
- **One rule for options that do not apply**: refused, for every command. The error says
  in one line what is wrong and where the option applies ("--theme does not apply to
  scenarios; it applies to a render, markdown, and diff"), and in a second line which
  help to read; on standard error, exit 2, as the guide gives for wrong usage. Refusing
  was chosen over ignoring because an option that is silently ignored looks like it
  worked: `check --horizontal` or `scenarios --theme dark` is a mistake about what the
  command does, and a script that passes them learns nothing. The same goes for every
  other usage error (unknown option, a value that is not allowed, a missing file
  argument). Node's message for an unknown option, which ended in a quote that was not
  closed, is replaced by "unknown option --bogus".
- **The exception**: `check` accepts `--locale` without saying so in its help: a later
  change gives it a meaning there (the findings in Japanese), and scripts that already
  pass it keep working. Until then the findings are in English.
- **The summary of a check counts errors** when there are any: `b.swim: 1 error,
  0 warnings, 0 notes` for a parse error, and the same for a file that cannot be read,
  which had no summary at all. Without an error the line is as it was, so that what
  reads it today is unchanged.

**Rejected**: ignoring options that do not apply (a mistake goes unnoticed); a help of
its own for a render (`suiren --help` is that help, with every option); printing the
whole help after a usage error (the reason scrolls away, and an agent pays for the
lines).

**Note, 2026-12-27**: the command `scenarios`, named above, was removed ([DD-135](DD-135-rules-and-scenarios-leave.md)).
