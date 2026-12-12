# UX hiccups

Small things that get in the way while writing. Not bugs in the reader's
judgment (those go in `wrong-notes.md`) and not new features (those go in
`feature-requests.md`): friction in the app as it is.

<!-- Newest first. One paragraph each: what happened, what you expected. -->

- **Nothing warns before the Claude login ends.** `claude -p` prints its
  ten-day warning to stderr, which Stet drops on a run that succeeds. Once
  the login has ended, the pill reads "Sign in again" with the one step
  (`claude auth login`) on hover (Dec 7, 2026), the same for Codex and for
  a spent plan ("Limit reached"). Expected: a warning before it ends, from
  `claude auth status`'s `loginExpiresAt` or that stderr line.
