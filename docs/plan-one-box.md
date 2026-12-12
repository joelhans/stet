# Plan: one box for asking Stet

Joel asked for this on Dec 12, 2026. New pass had three tabs (From Stet,
From someone else, Talk it through) that asked the writer to pick a mode
before saying anything. There is no real difference between them from the
writer's side: "Three structural concerns", "Wendy gave me this feedback:
…" and "I'm not sure who this is for" all go in one box, and Stet works
out what to do. "Talk it through" is not a name for anything either: the
box is where the writer asks Stet for whatever it can do. Settle it against
the thread's "Wendy's feedback end to end" mockup.

## What the writer sees

1. **One box.** New pass, and the first pass's question, show "What do you
   want from this pass?" over one reply box ("Ask for a read, paste
   feedback, or think out loud…"), the starter chips under it, and a quiet
   line: send nothing for an editorial read. No tabs, no name field.
2. **Empty or a chip reads at once.** Sending nothing starts the editorial
   read; a chip starts a read for that focus, as before.
3. **Anything typed goes to Stet** as a turn of the draft's one
   conversation (`talkTurn`, `TALK_KEY`), and the card turns to it. The
   turn's reply says what Stet made of the message:
   - **A focus to read for** (`read`): Stet starts a read for the writer's
     own words at once, the same as typing it in the old From Stet box.
   - **Someone's feedback** (`feedback`: whose, and where their words
     start in the writer's message, kept only when those words are there):
     Stet names what they asked for and offers two replies under it, "Go
     through them one at a time" and "Talk them over first". The first
     splits it (`splitFeedback`) into that person's pass, as today: their
     words quoted, their points in their order, no score. The second
     keeps talking; "Go through Wendy's points" stays offered as a reply
     until her pass exists.
   - **Anything else** is the conversation as before, ending in Plan the
     passes when it settles.
4. **No mode names.** The pass picker's row reads "Conversation with
   Stet", a talk's passes sit under "Planned in your conversation", and the
   card and pill read "Talking with Stet" while it is open.

## Decisions

1. **A clear focus reads at once** (Joel). Typed, it costs the talk turn
   that recognizes it; the chips and an empty box skip even that.
2. **Feedback stays a person's pass, after Stet asks** (Joel, "Ask first").
   The choice is in plain words, so the writer never needs to know what a
   pass is. Only the person's words go to the split: the writer's own line
   before them stays in the conversation.
3. **One conversation per draft.** A new pass that is not a read or a
   chip adds to it rather than starting another.
