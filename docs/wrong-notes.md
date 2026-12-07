# Notes that were wrong or useless

The reader is judged by feel until this list is long enough to judge it by.
Add every note that should not have been raised: the whole note, where it
landed, and why it was wrong. Dismissals are also kept per file in the app's
data folder, so a note you only dismissed is not lost; this log is for the
ones worth a sentence of explanation.

Why a note was wrong, in rough buckets, so patterns show up:

- **wrong**: the claim is false (the piece does explain it, the sentence is not long)
- **component**: the content lives in a component the reader cannot see
- **covered**: the point is made elsewhere in the piece
- **duplicate**: the same thing raised twice, or raised at a depth that is not its own
- **nitpick**: true, but not worth stopping for
- **taste**: a style call the writer does not share
- **brief**: ignores or contradicts the brief

## Log

<!-- Newest first. Copy the block below. -->

### YYYY-MM-DD · file.mdx · depth · kind

> The note, pasted whole.

Quoted span: "…"

Why: bucket, then a sentence.

### 2026-11-14 · product launch post · line · clarity

> In the opening line, readers can't picture what it means for words to
> "turn into [product]," so the main promise reads as a slogan. Is the claim
> that a request becomes configuration, a live endpoint, or
> something else?

Quoted span: "Now you can just say it, in your own words, and watch it turn into
_[product]_."

Why: covered. The next paragraph answers it ("Let me show
you what it can do…" and the walkthrough). The section read
carries the whole draft, so the reader could see that paragraph and
judged the line without it. It is also not a Line note: questioning the
piece's main promise is Shape's job, and at Line the purpose is settled.

## Typo hunting at Shape (Dec 1, 2026)

A comparison read (Pass 1, Against Draft 1) raised the point "Restore the
real-time automation and human-review story, and then fix the typos and
stray dates, so that readers trust the precision." Working it,
Stet offered "One more thing: the sentence about the automated rule and
human review still has two typos. Ready to jump there?", then on the
next turn: "I made another mistake: this sentence has no typos… The real
slip is two paragraphs later, where \"and\" comes twice in a row."

Why: wrong step, and wrong. Typos are Line's, where notes mark them
line by line; the comparison prompt let one into a point, and the point
prompt followed it, inventing slips that were not there. Both prompts
now keep copy out of Shape (`compare.ts`, `point.ts`).

## "Paste the bullets" (Dec 2, 2026)

Working a point about the list inside `<Aside>`, Stet said "The bullets did
not come through, so I cannot check the new order" and then "Paste the
bullets as text directly into your next message."

Why: the list was in the draft it had. A check sends only the marked
passage (the intro sentence) as "You changed", and nothing told the
reader the whole draft above is current, so it treated the list as
missing. The point and conversation prompts now say so and never ask the
writer to paste draft text.
