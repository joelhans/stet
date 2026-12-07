# UX hiccups

Small things that get in the way while writing. Not bugs in the reader's
judgment (those go in `wrong-notes.md`) and not new features (those go in
`feature-requests.md`): friction in the app as it is.

<!-- Newest first. One paragraph each: what happened, what you expected. -->

- **Claude over HTTP fails every Shape read.** With an HTTP gateway provider
  and `anthropic:claude-sonnet-4-6`, the read fails with "400 …
  output_config.format.schema: For 'integer' type,
  properties maximum, minimum are not supported". The letter's `score`
  (`schemas.ts`) and the re-score's (`point.ts`) carry `minimum: 1,
  maximum: 5`, which Anthropic's structured output rejects; OpenAI models
  through the same gateway read fine. Expected: the schema drops the
  bounds and the code checks 1 to 5 itself (as `validImpression` does
  on load), so any HTTP route to Claude works.

- **The dock cuts its own label.** On v0.5.2 at 1280 px, the dock's row
  truncates "Point 1 of 1" beside the score dots to "Po…", and "All done"
  to "All…".
  Expected: the row fits the score and "Point N of M", or drops the
  label before it clips it.

- **Line raised 21 notes on one post.** One post (about
  2,500 words, 8 sections) got 21 open notes in one Line read (20 on
  v0.5.2), each
  section within its budget. With the margin open it reads as a wall.
  Expected: a first Line read hands back a set an editor would, probably
  a cap across the whole piece as well as per section.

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

- **An expired Claude login reads as "Read failed".** The `claude` CLI's
  saved login reached its fixed end date, and every read failed with the
  CLI's own message in the pill's tooltip ("this login reached its time
  limit and cannot be renewed…"), which also suggests `claude setup-token`,
  the wrong fix for a Dock-launched app. Nothing warned ahead: `claude -p`
  prints its ten-day warning to stderr, which Stet drops. Expected: the
  pill says "Sign in to Claude again" and the tooltip or Settings gives the
  one step (run `claude auth login` in a terminal, then Read again); the
  same for a usage limit ("Claude limit reached, resets at …") and for
  codex's login; and a warning before the login ends, from `claude auth
  status`'s `loginExpiresAt`.
