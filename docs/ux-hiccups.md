# UX hiccups

Small things that get in the way while writing. Not bugs in the reader's
judgment (those go in `wrong-notes.md`) and not new features (those go in
`feature-requests.md`): friction in the app as it is.

<!-- Newest first. One paragraph each: what happened, what you expected. -->

- **The Shape card's menu is too long to find anything in.** With seven
  passes, Draft 1's passes, and the points of the pass at hand, the
  chevron opens one long scrolling list where Skip, Mark done, the
  points, every pass, and New pass all compete. Expected: a menu short
  enough to read at a glance, with the pass at hand's points and actions
  first and other passes and earlier drafts somewhere quieter. Fix before
  launch.

- **The dock cuts its own label.** On v0.5.2 at 1280 px, the dock's row
  truncates "Point 1 of 1" beside the score dots to "Po…", and "All done"
  to "All…".
  Expected: the row fits the score and "Point N of M", or drops the
  label before it clips it.

- **Settings is a long, messy modal.** Five provider cards, the model, the
  house guide (its help text squeezed into a narrow column beside the
  button), and Research (folders, MCP servers, a long explanation) all
  stack in one scrolling dialog, and the provider labels run past the
  cards' edges. Expected: Settings fills the window and is organized into
  sections (Model, House guide, Research), each with room for its
  explanation. See also "Claude only" in `feature-requests.md`.

- **Answering the brief questions feels like busywork.** When the reader
  questions the brief, the writer doesn't know how to respond and ends up
  tweaking the brief just to satisfy the questions, not doing anything that
  helps the piece. Expected: not sure yet. The brief step needs rethinking:
  what the questions are for, and whether answering them should change the
  brief, go in a reply, or just be something to think about before Shape.

- **Nothing warns before the Claude login ends.** `claude -p` prints its
  ten-day warning to stderr, which Stet drops on a run that succeeds. Once
  the login has ended, the pill reads "Sign in again" with the one step
  (`claude auth login`) on hover (Dec 7, 2026), the same for Codex and for
  a spent plan ("Limit reached"). Expected: a warning before it ends, from
  `claude auth status`'s `loginExpiresAt` or that stderr line.
