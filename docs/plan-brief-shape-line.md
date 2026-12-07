# Plan: Brief → Shape → Line

Built on Oct 30, 2026, in the order below (closed notes first). Kept as the
record of what was decided.

Lifts the freeze for one change: the four depths (Shape, Flow, Sentences,
Copy) become three steps in the pill, in the order an editor works.

- **Brief**: settle what the piece is for. The writer writes the brief in a
  popover above the pill (no sidebar), and the reader questions it: is the
  purpose a real reason to exist, is the audience specific enough to judge
  against, does the promise follow, does the flow keep it.
- **Shape**: the big picture, directed by the writer. Today's Shape and Flow
  in one step. The writer can say what they want from this pass ("three
  structural concerns", "only claims that need checking", "does each
  section serve the reader I named"), and the reader sticks to that.
  Notes sit beside the sections; the critique letter (score, what works,
  what could be improved) stays. Each focus is its own pass, and earlier
  passes stay one click away, letter and notes included.
- **Line**: the reader leads. Today's Sentences and Copy in one step:
  clarity and copy notes beside the lines. No score and no letter.

The rule that the AI never writes still holds: it never writes the brief,
the focus, or the draft.

## Decisions to confirm

1. **Brief is a step, not just a toggle.** Clicking it opens the brief
   popover (⌘⇧B still works), with the reader's questions under each field.
   It puts nothing in the margin, because its notes are about the brief,
   not the draft.
2. **Shape reads section by section again**, plus one read of the whole
   piece for the letter. Today Shape is a single whole-piece call. Section
   reads let it say "this section doesn't serve the reader you named" on
   the section itself, which is what the X reply asked for, and they carry
   the flow notes Flow used to raise.
3. **The focus is free text with a few starter chips** written by the app,
   kept with its pass (see 7), and shown at the top of the Shape popover while it
   applies. Empty means the default editorial lenses. A number in the focus
   ("three") caps the notes; the per-section budget still applies.
4. **Line drops the whole-piece read.** It saves a call per pass. Recurring
   slips are already raised once, on their first instance, per section.
5. **Line gets a budget per kind**, so copy notes can't push out clarity
   notes: up to 3 clarity and 3 copy per section.
6. **Existing notes keep their kinds**; only the mapping from kind to step
   changes. Saved sessions move `flow` to `shape` and `sentence`/`copy` to
   `line`. The Shape impression is kept; the Flow, Sentences and Copy
   impressions are dropped.
7. **Shape has passes.** A pass is a focus, its letter, its notes, and its
   conversation. The Shape popover opens on the pass you're on, and its
   header names it: "Pass 2 · Fact check ●●●○○". The header opens a short
   list of earlier passes, each with its focus, its score, and how many of
   its notes are still open.
   - "New pass" asks for a focus (with the chips) and reads.
   - Picking an earlier pass makes it the one you're on: the margin shows
     its notes, the popover its letter and conversation, and "Read again"
     reads with its focus. There's no separate read-only view.
   - Stepping between passes swaps the notes on screen, the way stepping
     between depths does; nothing is deleted.
   - The reader is told about every earlier pass's notes, so a new pass
     doesn't raise them again.
   - Line has no passes: it stays one ongoing read.
8. **Closed notes stay as history.** A note the writer dismissed or the
   reader resolved stays where it was: its pin is a check, and its bubble
   is faded light gray with a green check, its thread still readable. Only
   open notes count toward the pill's number and the budgets.
   - This adds a second color, a quiet green (`--color-done`) used only for
     that check.
   - "Dismiss" becomes "Done"; a done note can be reopened.
   - Notes from before this change that were dismissed come back as done.

## Steps (one commit each)

1. **Core depth model** (`packages/core`).
   - `DEPTHS = ['brief', 'shape', 'line']`.
   - `DEPTH_OF_KIND`: purpose, audience, question and flow go to `shape`;
     clarity and copy go to `line`. No kind maps to `brief`.
   - `SECTION_BUDGET` becomes a budget per kind at `line`, and `withinBudget`
     counts by kind there.
   - `Impression.depth` is only ever `shape`.
   - The heuristic critic moves "long paragraph" to `shape` and "long
     sentence" to `line`.
   - Tests updated.
2. **Prompts and critic** (`packages/ai`).
   - One Shape lens: today's shape and flow instructions merged, with
     purpose and audience judged per section against the brief.
   - One Line lens: clarity and copy together.
   - `critic.ts`: Shape gets section reads plus the impression read (with
     `SHAPE_INSTRUCTIONS`). Line gets section reads only, with no
     `scoreInstructions` and no `WHOLE_INSTRUCTIONS` read.
   - `brief` never runs the critic.
   - `CriticInput.focus` goes into the prompt after the brief, under
     "## What the writer asked for", with a rule to raise nothing outside it.
   - Cache keys include the focus.
3. **Session migration and App** (`sessionStore.ts`, `App.tsx`,
   `editor/notes.ts`).
   - Map old depths as in decision 6.
   - `startOver` keeps the brief.
   - Stepping to Brief does not start a read.
4. **Pill** (`ReaderPill.tsx`).
   - Stepper: Brief · Shape ●●●○○ · Line.
   - The dots and letter appear at Shape only.
5. **Brief popover** replaces `BriefPanel.tsx` (deleted, along with
   `showBrief` and the grid column).
   - The same popover frame as the letter.
   - The four fields fill it at roughly 20/20/20/40, with no manual resizing.
   - The caution dot stays until purpose and audience are filled in.
   - Before building, sketch two or three directions and pick one; the bar
     is "delightful".
6. **Brief review** (`packages/ai/src/brief.ts`, new).
   - `reviewBrief(client, { brief, doc })` returns at most one question per
     field, two sentences at most.
   - It's schema-validated and dropped if it offers wording.
   - It runs when a brief field loses focus and when the writer steps to
     Brief with an unreviewed brief.
   - It's saved per file in the session. The writer can dismiss each
     question, and it shows under its field in the popover.
7. **Shape passes** (`sessionStore.ts`, `App.tsx`, `ReaderPill.tsx`).
   - `Session.passes: ShapePass[]` (`id`, `focus`, `createdAt`,
     `impression`) and `Session.activePass` replace the Shape impression.
   - Shape notes carry `pass`, and the piece conversation is keyed
     `piece:<pass id>`.
   - `shownNotes` filters Shape notes by the active pass.
   - Saved sessions become pass 1 with an empty focus, labeled "First read".
   - The popover header gets the pass switcher and "New pass", with the
     focus field and its chips.
   - `startOver` forgets every pass.
8. **Closed notes as history** (`NoteCard.tsx`, `NoteBubble.tsx`,
   `editor/notes.ts`, `critique.ts`).
   - Dismissed and resolved notes keep their anchor, pin and bubble.
   - "Done" replaces "Dismiss", with "Reopen" on a done note.
   - `--color-done` for the check.
   - Mapped through edits like open notes; a done note whose span is
     deleted goes stale and drops off, as today.
   - This step doesn't depend on the others, so it can land first.
9. **Docs.** Update AGENTS.md (depth model, the pill, the brief, the freeze
   exception) and close the related entries in `feature-requests.md` and
   `ux-hiccups.md`.

Each step leaves `pnpm check` and `pnpm test` green. Steps 4–8 are checked in
the browser build against a mock Responses server, as the bubble fix was.

## Not in this change

Subtler motion, find, dropping the import lines, and the X "voices" and
fact-check requests stay in `feature-requests.md`.
