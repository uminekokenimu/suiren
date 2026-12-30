# Security

suiren turns text into SVG and HTML, in programs and pages that other people write. A
source that makes it write markup of its own, run a script, read or write a file it was
not given, or hang is a security problem.

- **Files.** Only the command line touches files. It reads the files it is given (a
  symbolic link among them is read as the file it leads to) and writes each output only
  inside the folder where that output is named: a link on disk that leads an output out
  of that folder is refused, and nothing is written
  ([the rule for every command](docs/GUIDE.md#command-line)).
- **Hanging.** With `limits` the work for a diagram is bounded
  ([Text nobody has checked](docs/GUIDE.md#text-nobody-has-checked)): a source that
  takes long in spite of them is a security problem. A diagram drawn without `limits`
  may take long, a few thousand characters many seconds, and that alone is none; a
  program that draws the text of strangers sets `limits`, as the playground and the
  editor extension do.

## Reporting

Report it in private: on GitHub, **Security**, **Report a vulnerability**
(<https://github.com/uminekokenimu/suiren/security/advisories/new>). Please do not open a
public issue for it. Say which version you used and give the smallest source that shows
the problem.

## Versions

Fixes go into the newest release.
