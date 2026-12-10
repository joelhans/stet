# Plan: talk it through, then get coached through a plan

Built (steps 1–6), Dec 9, 2026, on the `talk-it-through` branch. Joel asked for this on Dec 9, 2026, from a conversation about a draft
("Standups waste the morning") that worked better than any
pass: he pasted a call transcript, talked about who the reader is, asked
whether the thesis still held, and only then knew how he wanted to be
coached. Settle it against the thread's "Talk it through prototype"
artifact.

It builds two items from the docked letter's Later list, **talk it
through** and **a path through the passes**, and answers **a full-screen
conversation with the reader** from `feature-requests.md`, in the card for
now.

Today Stet can coach the writer through ordered points, from its own read
or from a person's feedback. What it cannot do is the conversation before
that: working out the reader and the thesis, laying out options, and ending
with a plan. The pass's conversation about the piece is the wrong place for
it: its replies are held to about fifty words and one move, it hangs off a
pass that already exists, and it never becomes passes.

## What the writer sees

1. **Talk it through.** New pass gets a third tab beside From Stet and From
   someone else. The first pass's question ("What should it read for?")
   offers it too. The card turns to a conversation: the writer pastes call
   notes, feedback, or loose thoughts and talks. Stet's replies can run
   long, lay out two or three ways to go with what each costs, and
   recommend one. Research works as it does in every thread.
2. **Stet proposes a plan.** When the writer asks ("plan it", "how would
   you coach me through this?"), or when Stet judges the conversation has
   settled and offers it as the conversation's last word (Plan the passes,
   or Keep talking), the card shows the plan: at most `MAX_PLAN_PASSES` (3)
   passes in order, each with a short name and at most `MAX_POINTS` (4)
   points, each point with the passages it bears on. One sentence on top
   says why this order. The conversation folds under one line above it.
3. **The writer changes it by talking.** The reply box under the plan reads
   "Change the plan…": "put the evidence first", "fold the cuts into Pass
   2", "drop point 3". Stet answers with the whole plan again; the card
   shows the new one and marks what moved. There are no drag handles or
   edit fields: the plan is Stet's to write, the writer's to accept.
4. **Accept.** Start Pass 1 creates the planned passes in order and opens
   the card on Pass 1, point 1. Stet scores how far the draft has come on
   the pass's own focus (one small call, `scorePass`) when the writer
   starts it and each time a point closes. The plan's other passes never
   hold the score down, so a worked planned pass can reach 5. Talk it
   through is also in the pass menu, so it works before there is a brief.
5. **The plan carries on.** When a planned pass's points are all done, the
   card's first button is "On to Pass 2 · Evidence and the big number", not
   New pass. A planned pass never offers "What keeps it at N": the plan
   is Stet's, so a gap it left out is Stet's to own, not the writer's to
   linger on.
   After the last planned pass the card offers On to Line as today. The
   pill reads "Point 2 of 3" as on any pass; the card's header names the
   pass.

## Decisions

1. **Planned points stay fixed** (Joel). They are what the writer agreed
   to. A planned pass never runs Stet's own whole-piece read on top, so no
   new points pile on; its score comes from `scorePass` (score, summary,
   held) when it starts. New concerns wait for a new pass, as everywhere.
2. **The brief is pointed to, never written** (Joel). When the
   conversation settled something the brief contradicts, the plan says so
   in one sentence per part of the brief ("Your brief says it's for
   developers; you've settled on managers who stopped running
   standups around 2021") with Open the brief. A nudge that hands over wording
   for the brief is dropped. With no brief at all, the plan says nothing
   about one.
3. **A plan can call for a rewrite** (Joel). When the conversation lands on
   a different piece (a new thesis the whole draft would rebuild around),
   the plan says why in one sentence and its first button is "Start Draft 2
   with this plan", which opens the usual start-a-draft question (this
   draft's text or a blank page). The new draft answers the plan, and its
   planned passes are the new draft's: the card opens on them the way a new
   draft opens on what it answers, and Start Pass 1 begins the coaching
   once the writer has something down. "Work it in this draft instead"
   accepts the same passes here.
4. **It lives in the card** (Joel), at the width the writer drags it to
   (340 to 760 px). The conversation fills the card (`Thread`'s `fill`) and
   only it scrolls. A full-window mode waits until the card proves too
   small.
5. **One plan per draft.** `Session.plan` holds the conversation (keyed
   `TALK_KEY` in `Session.discussions`); each plan Stet proposes rides on
   its reply (`DiscussionMessage.plan`), and the latest is the plan.
   Talking it through again in the same draft continues that conversation;
   accepting a new plan replaces passes of an earlier plan that have no
   point done yet and leaves the rest. The plan is not a pass. The card's
   menu has "The plan" to go back to it, and the reply box under the plan
   stays until a planned point is done.
6. **The no-wording rule holds.** The plan, its points, its reason, and
   the brief nudges are moves, never wording: anything that quotes words
   the writer never wrote (not the draft, not what they pasted) is dropped,
   the way `splitFeedback` drops points. A passage not in the draft drops
   the spot and keeps the point. In the conversation the writer asked, so
   Stet may give a short example when asked for wording, as in every
   thread.
7. **Replies are long when they need to be.** The talk rules start from
   the discussion rules but drop the fifty-word default: a reply is as long
   as the question needs, in short paragraphs, and may lay out options with
   one recommended. It still never writes the draft, still asks at most one
   question, and still names the cost to the reader of each way.

## Steps (one push each, landed as each works)

1. **The conversation.** `packages/ai/src/talk.ts`: `TALK_RULES`,
   `talkTurn` (reply, `ready` when Stet thinks it is time to plan,
   `suggestLookup`), on `contextText` with the subject "what the writer
   wants from the next draft". `Session.plan` and its conversation; the
   Talk it through tab and the first pass's offer; the card's talking face.
2. **The plan.** `proposePlan` and `planSchema` (why, passes: label, focus,
   points with quotes; brief nudges; rewrite and its reason), with the
   wording and quote checks. The plan face; a reply under it asks for a new
   plan. Tests with that conversation as the fixture: three passes,
   the reader nudge, nothing quoting words nobody wrote.
3. **Accept and carry on.** Planned passes (`ShapePass.plan`, the plan's
   id), fixed points, `scorePass` on start, "On to Pass N" when one ends,
   and the card's handover box.
4. **The brief nudges** on the plan face, opening Brief.
5. **The rewrite.** "Start Draft 2 with this plan": the plan as what the
   new draft answers (a `Yardstick` for a plan in `compare.ts`), its passes
   created in the new draft, and the comparison read judging against it.
6. **AGENTS.md**: Shape gains a plan before its passes; `feature-requests.md`
   moves the three requests to Built.

## Later

- **No brief until it matters** (Joel is considering it): start a file
  without the Brief step and raise the brief only when the draft's quality
  needs it, such as a plan nudge or a Shape read that cannot judge
  audience. Talking it through covers much of what the brief does now.
- **Full-window conversation**, if the card proves too narrow for long
  pastes.
- **Peer review from GitHub into a talk**: pull a PR's review in as the
  first message instead of a person's pass.
