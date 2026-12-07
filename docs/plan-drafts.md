# Plan: drafts, and reading one against the last

Written Nov 26, 2026, for v0.5.0. Joel asked for it after a colleague's review of
a draft: they did not ask for four fixes, they asked for a different
telling ("a story, not a body of evidence": where it started, what went
wrong, and how it has been unwound since). Splitting that into points and places turns a
rewrite into patching. Stet needs a way to say "this calls for a new
draft", keep the old one, and then judge the new one against it.

The rule that the AI never writes holds throughout: Stet keeps the
writer's earlier text and reads both versions; it never carries wording
from one draft to the other, and a comparison quotes only what the writer
wrote.

## What the writer sees

- **A file has drafts.** The header shows "Draft 2" beside the file name
  once there is more than one. A file starts as Draft 1 and nothing
  changes for a writer who never starts another.
- **Start a new draft.** From the Shape card's menu ("Start draft 2…"),
  from a finished pass, and from the bridge below. It asks one thing:
  which feedback this draft answers, with the pass on screen checked and
  the file's other passes listed (Stet's letters and people's reviews
  alike). Starting freezes Draft 1 as it stands, with its passes, notes,
  and conversations, and the file carries on as Draft 2 with no passes of
  its own yet. The text in the editor does not change: the writer rewrites
  in place, from their own words.
- **The last draft sits beside the new one, from the start** (Joel: "I'm
  gonna need the side by side from the beginning"). Starting Draft 2 opens
  Draft 1 in a read-only pane to the left of the working draft, scrolled
  to where the writer was. The writer rewrites on the right with the old
  telling in sight. The pane's header reads "Draft 1 · Nov 24", picks
  another earlier draft once there are several, and has an X; the header's
  Draft 1 button and ⌘⇧D bring it back. The writer may select, copy, and
  search (⌘F in the pane) in it: it is their own text. Its letters are in
  the card's menu under "Draft 1's passes", shown as they were, read only.
- **Read against Draft 1.** Once Draft 2 differs enough from Draft 1, the
  card offers "Compare with Draft 1" (and the menu always has it). Stet
  reads both and writes a comparison letter, which is Draft 2's first
  pass:
  - **The score, then and now**: Draft 1's score beside Draft 2's (dots
    for each), and one sentence on what changed for the reader.
  - **What it answered**: each ask from the chosen feedback, marked met,
    partly met, or not met, with where in Draft 2 (a person's asks in
    their order; Stet's own points in theirs).
  - **What it lost**: what Draft 1's letters said works that Draft 2 no
    longer does, quoting Draft 1.
  - **What's new**: at most three problems Draft 2 introduced, quoting
    Draft 2.
  - Then the points, as in any pass: every ask not met, everything lost,
    and every new problem, in the order to work them, worked one at a time
    in the card exactly like any other point (open, check after a pause,
    Take me there, done, the score rises). Points about what was lost
    point at Draft 1's passage too: opening one scrolls the pane to it
    and marks it with the brace, labeled "was", while the working draft
    gets "here" as usual.
- **The bridge.** When the writer pastes someone's feedback, Stet already
  splits it into points. It now also says when the feedback asks for a
  different piece rather than changes to this one ("Theo is asking for a
  new telling, not fixes in four places."), and the card offers "Start a
  new draft against Theo's review" above the points. The writer can still
  work the points instead.

## Decisions

1. **Drafts live in Stet's data, not on disk.** One file on disk, the
   working draft. Earlier drafts are snapshots in the session store, keyed
   with the file (`fileKey`), like notes and passes. No second file to
   juggle, nothing to commit by accident: Commit on a PR file commits the
   working draft only.
2. **A snapshot is the session as it was.** `Draft` in `sessionStore.ts`:
   `n`, `createdAt`, `text`, `passes`, `notes`, `discussions`, `read`, and
   `answers` (the pass ids, or a person's pass, it was started against;
   empty for Draft 1). `Session.drafts` holds the frozen ones, oldest
   first, and `Session.draft` is the working draft's number. A saved
   session without them is Draft 1. The brief is the file's and carries
   over; the writer may change it.
3. **The working draft starts clean.** No passes, no notes, depth Shape.
   The card opens on "Compare with Draft 1" once the text has moved on
   (more than a sentence or two changed, by a word diff), and before that
   on the usual "What should it read for?".
4. **The comparison is one call.** `compareDrafts` in
   `packages/ai/src/compare.ts`: both drafts as prose (`prose.ts`), the
   brief, the house guide, Draft 1's letters (score, what works, points
   and their state), and the feedback it answers (a person's words whole).
   Its schema returns the new score, the sentence, `answered` (ask,
   verdict, quotes in Draft 2), `lost` (what, quotes in Draft 1), `added`
   (at most three, quotes in Draft 2), and the ordered points. A quote not
   found in its draft is dropped and the item kept, as with points today;
   an item that hands over wording is dropped (`rejectRewrites`).
5. **A comparison pass is a pass.** `ShapePass.compare` holds the
   comparison (`against`: the draft number, the scores, `answered`,
   `lost`, `added`); its `points` are worked like any other. The letter
   face shows the comparison sections in place of "What works". Re-score
   on each closed point judges Draft 2 alone, as now.
6. **Old drafts are never re-read.** Their letters stand as they were;
   only the working draft gets new passes.
7. **The bridge is a flag on the split.** `feedbackSchema` gains
   `rewrite` (true when the feedback asks for a different structure or
   telling, not changes in places) and `why` (one sentence, no wording).
   Stet's own letter does not raise it; a low score already says so, and
   "Start draft 2…" is in the menu.
8. **The pane's layout.** Left of the working draft, its own scroller,
   in the draft font a size smaller and in muted ink, so the eye knows
   which side is live. It takes up to 40% of the room left of the card
   strip, at least 320 px, with a drag handle between the two that is
   remembered per file; the working draft gives up its centering and
   keeps at least 56ch. When the window is too narrow for both, the pane
   overlays the left half while it has focus and slides back to a 40 px
   tab on blur. The two scroll independently: in a rewrite the texts do
   not line up, so a scroll sync would point at the wrong place. The
   card and Line's bubbles stay on the right, over the working draft
   only; the old draft has no pins, braces other than "was", or notes.
9. **Going back.** No "restore Draft 1 as working" in v0.5.0; the writer
   can open it and copy. Revisit if Joel asks.

## Steps (one PR each, merged as each works)

Steps 1 to 3 are built on the `plan-drafts` branch (PR #11), with the plan.

1. **Drafts in the session.** `Draft`, `Session.drafts` and
   `Session.draft`, loading old sessions as Draft 1, "Start draft 2…" with
   its question, the header label, and the side-by-side pane: a second,
   read-only CodeMirror view of the last draft, open from the moment
   Draft 2 starts, with its header, ⌘⇧D, the drag handle, the narrow
   overlay, and its passes in the card's menu. Tests for the session
   shape and the freeze.
2. **The comparison read.** `compareDrafts` and its schema and tests
   (dropped quotes, dropped wording, verdict order), `ShapePass.compare`,
   the comparison letter face, "Compare with Draft 1", and its points
   worked in the card, with a lost point's Draft 1 passage marked "was"
   in the pane.
3. **The bridge.** `rewrite` and `why` on the feedback split, and "Start
   a new draft against …" on a person's pass.
4. **Release v0.5.0**, once Joel has run a real rewrite through it.

## Later

- **A path through drafts and passes**: the path idea from
  `plan-docked-letter.md`, with "start a new draft" as one of its steps.
- **Compare any two drafts**, not just the working one with the last.
