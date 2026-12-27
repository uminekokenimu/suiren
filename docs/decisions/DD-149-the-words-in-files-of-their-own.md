# DD-149: The Words in Files of Their Own

**Status**: Current. It goes on from [DD-106](DD-106-messages-in-japanese.md).

**Question**: DD-106 gave each module one table of words for each language. The tables stood inside
the files of the logic: up to two fifths of such a file was sentences, so the logic was read around
them, and the outward texts could not be read alone.

**Decision**: the tables of words stand in files of their own, one for each module that has them:

| Module | Its words |
|---|---|
| `parser.ts` | `parserwords.ts` |
| `check.ts` | `checkwords.ts` |
| `accessibility.ts` | `accessibilitywords.ts` |
| `diff.ts` | `diffwords.ts` |
| `cli.ts` | `cliwords.ts` |
| `markdown.ts` | `markdownwords.ts` |
| `ids.ts` | `idwords.ts` |

A words file holds the two tables, the type of a table, what only the tables use, and the function
that gives the table of a language. It knows nothing of the logic: it never imports its module. A
value of the logic that a sentence quotes is handed to the sentence.

**Why**: the files of the logic are up to two fifths shorter and hold no sentence, the outward texts
can be read and reviewed alone, and the place that finds something only names a key and hands values.

**What stays of DD-106**: one table for each language, the Japanese one typed by the English one, and
the test for sentences outside the tables.

**Weighed and not done**:
- One file for each language for the whole tool. A module used alone would carry the words of every
  module.
- The entries as plain text with placeholders that a small function fills, so that the tables are data
  alone. It needs a small format of its own with rules for plurals and lists, and the compiler would
  no longer check the values that a sentence is handed. It can be weighed again when a third language,
  or words supplied from outside, are wanted.
