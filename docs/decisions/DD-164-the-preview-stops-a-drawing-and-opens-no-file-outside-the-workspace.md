# DD-164: The Preview Stops a Drawing and Opens No File Outside the Workspace

**Status**: Current (2026-12-30). Extends DD-070 (drawing on a worker thread), DD-024 (links), and
DD-053 (the preview of `.swim` files).

**Context**: Three things in the extension's preview of a `.swim` file.

- The queue of DD-070 stopped a drawing only when its text changed. Closing a preview took its request
  out of the queue and left the worker drawing. Previews, saved files, and comparisons share the one
  worker, so a text that takes minutes to draw held up all of them, also after its preview was gone,
  and nothing bounded the time of one drawing.
- A click on a linked step opened the file that the link names beside the diagram, wherever `..` led:
  also a file outside the folders that are open, such as `../../../etc/passwd`.
- The nonce of the preview's content security policy came from `Math.random()`, which is not made to
  be hard to guess.

**Decision**:

1. **A drawing that nobody waits for is stopped.** `cancel(key)` of the render queue stops the worker
   when it draws under that key, as a new request under the key always did, and the next job starts
   on a new worker.
2. **A drawing has 60 seconds** (`DRAW_LIMIT_MS` in `vscode/extension.cjs`, the queue's `timeLimit`).
   After them the worker is stopped and the request is answered with an error in the place of the
   drawing, in the language of the editor: the banner of the preview, or the message of a save or a
   comparison. The largest example of the repository, 1000 parts, takes about 20 s. Without a worker
   (it could not start, and diagrams are drawn in the extension host) nothing can be stopped.
3. **A link opens a file only inside the workspace.** The target, with every `..` resolved, is asked
   of `workspace.getWorkspaceFolder`. Outside every folder it is not looked for and not opened, and a
   warning names the path as the link has it and says why. Addresses with `http:`, `https:`, and
   `mailto:` open as before.
4. **The nonce** is 16 bytes of `crypto.randomBytes`, written as 32 hexadecimal digits.

**Consequences**: A diagram that needs more than 60 seconds on a slow machine is not previewed or
saved from the editor; the command line has no such bound. A `.swim` file opened by itself, without a
folder, follows no links to files, and neither does a link that leads from a folder to a file beside
it. A symbolic link inside a folder that leads out of it is followed: the file API of VS Code names
the path, not where it leads.

**Alternatives considered**:
- *Asking before a file outside the workspace is opened.* A question that is answered with yes out of
  habit protects nobody.
- *The folder of the diagram as the bound where no folder is open.* Looser than the rule above, and a
  second rule to explain. None until somebody needs it.
- *A setting for the time.* None until somebody needs one.

**Verification**: `test/vscode.test.js`, with the fake `vscode` module and real worker threads: a
drawing of minutes is cancelled and the next request is answered; with a `timeLimit` of one second it
is stopped and answered in English and in Japanese, and the next one is drawn; targets inside two
folders open, five outside do not, are not looked for, and are named; without a folder none opens; two
previews have two nonces and `Math.random()` is not called.
