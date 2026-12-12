# Plan: Shape works point by point

Built (steps 1–6), Nov 25, 2026. Joel asked for this on Nov 25, 2026, when the freeze ended,
and settled it the same day against a clickable prototype (the thread's
"Coaching-first prototype" artifact).

It brings together four requests from `feature-requests.md`: **keep the
critique letter beside the draft, and passes with no notes**, **coach the
writer through human feedback**, **a full-screen conversation with the
reader**, and **let the score go up**. Joel is tired of specific notes as
the main way feedback arrives, especially on early passes where he is
getting the shape right. So the steps split by kind of feedback, the way
they already split by lens:

- **Shape works through points, in a floating card.** A Shape pass, from
  Stet or from a person, is a letter and an ordered list of points. The
  card beside the draft opens on the letter; one button takes the same
  card to the first point, and Stet walks the writer through it: where it
  lands in the draft, what to look up or decide, a check of the passage
  once the writer has changed it, and on to the next point. No pins at
  Shape.
- **Line keeps notes in the margin**, exactly as today: pins, bubbles,
  Done and Reopen, clarity and copy.

"Coaching" is our word for the behavior, never the writer's. The card
says Start with point 1, Pick up at point 2, Read the letter, Next point.

The rule that the AI never writes holds everywhere: no point, letter, or
reply carries wording for the draft, and nothing in the card has a copy or
insert control. A person's pasted feedback is shown as they wrote it; it
is the writer's to read, not the model's to apply.

## Decisions

1. **The card replaces the Shape popover.** It floats at the top of the
   right-hand strip where the bubbles sit at Line, over no scrim; the
   draft keeps its width and stays editable. The pill's Shape segment
   shows the pass's score dots (or the reviewer, for a person's pass) and
   "Point 2 of 4", and toggles the card (also ⌘⇧L). The X on the card puts
   it away. Stepping to Line puts it away; stepping back to Shape brings
   it out.
2. **The card has two faces, one at a time.**
   - **The letter**: the summary sentence, "What works", and "What would
     raise it, in order" (a person's pass: their words, quoted whole, and
     "Her points, in order"). Under it one button: Start with point 1, or
     Pick up at point N once started. Clicking a point goes to it.
   - **A point**: its text, Stet's latest message about it (earlier ones
     fold behind "Show N earlier messages"), at most one suggested action,
     and one reply box. The header is the pass name with a chevron, "2 of
     4", and the X; a row of segments under it shows each point's state
     and jumps to one on click.
   - Everything that is not the next step sits in the menu behind the
     pass name: Read the letter, Skip this point for now, Mark done, the
     list of points, other passes, New pass.
3. **One action at a time on a point.** The action is whatever Stet just
   suggested: Look it up, Take me there (when it offers another place),
   the two answers to a decision, or Next point once the point is done.
   Otherwise the card says "Edit the marked passage; Stet reads it when
   you pause", with Check now and (only while the passage is scrolled out
   of sight) Show me where on the line under it. The reply box's own
   buttons, Send and Look it up instead, appear only once it holds text;
   Look it up never shows twice. Enter sends.
4. **A point has spots.** Each spot is a quote in the draft the point
   bears on, anchored with the note machinery in `notes.ts` (it follows
   edits, survives cut and paste, goes stale when deleted) but drawn as
   the reading brace with the label "here", not as a pin. Opening a point
   scrolls the draft to its current spot. The card never counts places;
   Stet says when there is another one ("One more thing… Ready to jump
   there?"). A spot Stet notices mid-way (the same claim again further
   down) is added only through that same offer, never quietly, and only
   when its quote is really in the draft. A point whose quotes are all
   invented keeps the point and drops the spots.
5. **Stet checks the passage after a pause.** Only when the writer typed
   inside the current spot, on the same idle timer as today, and once per
   pause; Check now forces it. It judges the spot against the text as it
   is now (like `revisitNotes`): when it holds and another spot remains,
   it names what the change did well and offers the jump; when the last
   one holds, it marks the point done. Each point keeps its own
   conversation.
6. **The writer can overrule.** Mark done in the menu closes the point
   whatever Stet thinks; Stet says once what the reader would still run
   into, then accepts it (as it concedes on voice). Skip leaves it open
   and moves on.
7. **The score rises as points close.** Each point marked done (by Stet or
   the writer) triggers a small re-score call that returns only the score
   and the summary sentence. The letter, its "What works", and the points
   stay as they are; a fresh letter comes from a new pass. A person's pass
   has no score.
8. **A Stet pass is one read.** The whole-piece read returns the letter
   and at most 4 points, in the order to work them, fewer when the piece
   needs fewer, each with its spots. The Shape section reads, their budget
   lane, and `WHOLE_BUDGET` at Shape go away. Letter-only passes stop
   being an option, because every Shape pass is one.
9. **A person's pass.** New pass has From Stet (a focus, with the starter
   chips) and From someone else (a name and a paste box). Stet splits the
   pasted feedback into points (`splitFeedback`), finds each one's spots,
   and does not judge the feedback or add its own. A colleague's review of a
   draft is the test fixture: four points (a correction of fact, the
   incident to tell, whether to compare competitors, the stats they could
   not find). A person's pass is Shape only.
10. **Old Shape notes become points.** On load, each saved Shape note
    becomes a point with one spot (its quote), its status, and its thread;
    a pass's letter `moves` become points with no spots. Shape's note
    kinds (purpose, audience, flow, question) stop being notes; Line keeps
    clarity and copy. Destructive is fine (Joel).
11. **No opt-in to see Shape points as pins.** Left out.
12. **AGENTS.md** changes its non-negotiable from notes arriving as pins
    beside the draft to "Shape works through points in a floating card;
    Line notes in the margin", and its layout section to match each step.

## Steps (one PR each, merged as each works)

1. **Points.** `packages/core/src/point.ts`: `Point` (id, text, `from`
   when it came from an old note, status, spots, its pass) and `Spot`
   (quote, anchor). `ShapePass.points` in `sessionStore.ts`, and the
   migration: old Shape notes and letter moves become points, Shape notes
   leave `Session.notes`. The Shape popover lists the pass's points where
   it listed moves. Tests for the migration.
2. **A Stet pass reads once and returns points.** `impressionSchema`
   carries ordered points with spot quotes (cap 4); `critic.ts` drops the
   Shape section reads; invented quotes drop the spot, not the point; Shape
   stops producing notes. Remove the Shape budget lane.
3. **The card.** `ShapeCard.tsx` with the letter face and the point face,
   the menu, the segments, Start with / Pick up at, and the pill's point
   count; spots drawn with the reading brace. Remove the popover and its
   scrim. Update AGENTS.md.
4. **Working a point.** Per-point threads, the spot check after a pause
   and Check now, Take me there, added spots by offer, Mark done and Skip,
   and the conversation rules (empathetic and constructive: what worked
   before what remains, one point at a time, no wording).
5. **The score rises.** The re-score call on each point done; a filled
   dot animates in.
6. **A person's pass.** `packages/ai/src/feedback.ts` (`splitFeedback`),
   `ShapePass.source`, and From someone else on New pass.

## Later

- **Talk it through**: a conversation that ends in a plan of passes.
  Planned in `plan-talk-it-through.md`.
- **GitHub peer review, sorted by step.** Review summaries become a
  person's pass; line comments become anchored notes at Line. Built
  Nov 29 (see `feature-requests.md`).
- **A path through the passes** (Joel): after a first read, Stet proposes
  an ordered list of pass focuses ("first X, then Y, end with Z, then
  Line"), which the writer accepts, edits, or reorders. Easier now that
  points are already ordered. Planned in `plan-talk-it-through.md`, where
  the path comes out of a conversation.
- **The brief questions as points** on a first Shape pass, instead of
  questions in the brief letter (see `ux-hiccups.md`). Built with
  `plan-implicit-brief.md`, which also drops the Brief step.
