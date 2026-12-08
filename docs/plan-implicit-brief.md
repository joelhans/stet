# Plan: the brief Stet asks for only when it needs it

Written Dec 7, 2026, and built on the `implicit-brief` branch on Dec 8.
Joel asked for it after the brief questions kept
feeling like busywork (`ux-hiccups.md`): the writer fills in four blanks
before Stet will read, then tweaks them to satisfy questions that do
nothing for the piece. He picked "Lead the points" from the thread's
"Brief questions as points" mockup, then went further: drop the brief as
a step. Stet reads the draft for its purpose, audience, promise and flow,
and asks the writer only about what the draft leaves unclear and the
feedback depends on.

The rules that the AI never writes, and never writes the brief, hold
throughout. The reader asks; whatever ends up in the brief is the
writer's own words, typed by them. The reader's guesses are shown, never
saved as the brief.

## What the writer sees

- **No Brief step.** The stepper is Shape · Line. Opening a file with a
  draft in it goes to Shape, asks what the first pass should read for
  (as today, "Editorial read" being the empty answer), and reads. There
  is no "Waiting for a brief", no caution dot, no "Read without a brief".
- **The letter says what Stet read for.** One quiet line under the
  summary: "Reading for: developers choosing a tunnel provider, who should
  leave trusting ngrok's abuse controls." Clicking it opens the brief, so
  a wrong guess can be corrected before anyone asks.
- **Stet asks only when the draft leaves it unclear.** When the draft
  could serve two readers who want different things, or its purpose
  could be two different pieces, and the answer would change the
  feedback, the question leads the pass's points, tagged with the part it
  is about ("Brief · Audience"), its segment dashed. A clear draft gets
  none, and most drafts should.
- **A brief point is worked like any point.** Stet opens it with the
  question and what hangs on it. The writer answers in the reply box, or
  makes the draft say it, or marks it done when it was something to think
  about and nothing more. When Stet judges a reply settles it, the point
  closes ("Stet marked as Done") and that reply becomes that part of the
  brief, word for word.
- **The brief is still there, out of the way.** "The brief" in the Shape
  card's menu (and View ▸ Brief, ⌘⇧B) opens it as the dock's body, as
  today: the four blanks, holding only what the writer typed or answered.
  A writer who likes to think in a brief before drafting can still fill it
  in; nothing waits on it.

## Decisions

1. **The brief stays as data; the step and the gate go.** `Brief` and
   `briefStore.ts` stay, and every prompt still gets `briefToText`, which
   already says when a part is not decided. `'brief'` leaves `DEPTHS`; a
   session saved at `brief` loads at `shape`. `waitingForBrief`,
   `readWithoutBrief` and `readAnyway` in App go, and the model critic
   reads whenever it is set up.
2. **Stet reads once there is something to read.** No model read until
   the draft has a few paragraphs of its own prose (`wordCount(proseOf(text))`
   past a threshold, about 150 words); until then the offline checks run
   alone and the card says "Stet reads once there is a draft to read."
   This replaces the gate's other job, not paying for a read that will be
   thrown away.
3. **The Shape read asks, in the same call.** `impressionSchema` gains
   `readingFor` (who the piece is for and what they leave with, as the
   reader takes it from the draft and the brief; under twenty words; never
   wording for the draft) and `unclear` (questions, each `{ field,
   question, quotes }`). `BRIEF_INSTRUCTIONS`' rules move into
   `SHAPE_INSTRUCTIONS`: ask only where the answer would change the
   feedback, never about a part the writer has answered unless the draft
   disagrees with it, one sentence, no suggested answer. `reviewBrief` and
   `brief.ts` go.
4. **At most two brief questions, ahead of the letter's points.** They do
   not count against `MAX_POINTS`, so a pass is at most six points and
   usually four. They come first because the answer changes how the rest
   reads. A question that offers wording, or names a part already
   answered with no disagreement quoted, is dropped. Only Stet's own
   reads ask: a person's pass and a comparison pass never do, and a later
   pass hears every earlier point, so it does not ask again what was
   answered, skipped or marked done.
5. **`Point.brief`.** A point from a question carries `brief: BriefField`.
   `withLetter` puts them first; the card tags them and dashes their
   segments; `pointTurn` hears (in `PointSubject`) that the point is about
   the brief and that a reply which settles it becomes that part.
6. **Only the writer's reply is saved, and only when Stet says it
   settles the question.** On a brief point, a turn that marks the point
   done after a writer's reply saves that reply as the field (the flow:
   one beat per line). Closing it by Check now (the draft now says it) or
   Mark done saves nothing. A brief point never offers `choices`: a
   chosen answer would put the model's words in the brief. Its next step
   is the reply box, and Open the brief.
7. **`readingFor` is the letter's, not the brief.** It is kept on the
   `Impression` with the summary and shown on that letter only. Line
   reads hear it as the reader's own reading ("Stet read this as being
   for…; the writer has not said"), so notes and letters agree, and the
   brief's answered parts override it.
8. **A brief change does not re-read on its own.** Today a changed brief
   makes every step unread. Now an answer comes mid-pass, and a fresh
   letter would throw away the points being worked. So `Session.read`
   keys on the pass alone; a letter read against an older brief shows
   "Read against an earlier brief · Read again" under "Reading for", and
   the answer reaches every later turn, re-score and read.
9. **Old sessions.** Briefs already written stay and are read against.
   Saved `briefReview` questions become brief points at the head of the
   active pass, the way Shape notes became points. `Session.briefReview`
   goes.
10. **AGENTS.md** loses the Brief step, the gate, the brief's "Looks
    good" review and the pill's caution dot, and gains the brief points
    and the "Reading for" line. Its non-negotiable that the reader never
    writes the brief stays as it is.

## Steps (built as one PR)

1. **The brief out of the way.** Drop `'brief'` from `DEPTHS` and the
   stepper, the gate and its card copy, and "Looks good" with its review;
   the read threshold; "The brief" in the card's menu; `readingFor` in
   the schema and on the letter, opening the brief on a click; reads keyed
   on the pass, and the "earlier brief" line. Tests: a saved `brief`
   session loads at Shape.
2. **Brief questions as points.** `unclear` in the schema and its
   parsing (cap, answered parts, wording, quotes not in the draft), the
   rules in `SHAPE_INSTRUCTIONS`, `Point.brief` and `withLetter`, the tag
   and dashed segment, `pointTurn`'s brief rules with no `choices`, saving
   a settling reply into the brief, and `briefReview` migrated into
   points. Remove `brief.ts`. Tests: a question about an answered part is
   dropped; `choices` never survive on a brief point; old questions load
   as points ahead of the letter's.
3. **AGENTS.md**, `ux-hiccups.md` and `feature-requests.md` to match.

## Later

- **Ask before the first read** when a draft is too thin to read for
  anything, if writers starting from a blank page miss the brief more
  than the menu covers.
- **Voices** (`feature-requests.md`): a guide per client could carry a
  default audience, so Stet asks even less.
