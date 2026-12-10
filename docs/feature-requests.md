# Feature requests

Ideas, and what came of them. The freeze ended on Nov 25, 2026; a request
becomes a plan in `docs/` when Joel picks it.

## Built

- **Brief → Shape → Line** (Oct 30, 2026; see `plan-brief-shape-line.md`): the
  four depths became three steps; Shape passes with the writer's focus
  (from the X reply asking to set the scope per pass); Shape judges each
  section against the brief (from the X reply asking for "this section
  doesn't serve the reader you named"); the reader questions the brief
  itself; no letter at Line; the brief as a letter above the pill; closed
  notes kept as history.
- **Open from a pull request** (Nov 4, 2026): paste a PR link, pick one of its
  Markdown files, edit it, and commit it back to the PR's branch through the
  writer's `gh` login and the contents API; no clone.

- **A pass reads once** (Nov 16, 2026): each Shape pass and Line is read by
  the model once per brief; after that a pause brings only the offline
  checks and revisits of notes whose text changed. New concerns wait for
  "Read again" or a new pass. Shipped with the first round of UX fixes
  (brief reviewed once on "Looks good", which opens Shape; threads that
  say "you did it" and stop; Done closes the bubble; bubbles that fit;
  threads that no longer push the draft away; quotes without Markdown).
- **Research** (Nov 23, 2026; Joel asked): when a note needs a fact the
  writer does not have (how something works in a private codebase, a number
  from an analytics tool), "Look it up" under a note's thread or in the Shape
  conversation sends the question to `claude` with the folders and MCP
  servers chosen in Settings, and the answer comes back in that thread
  labeled Research, with the files and tool calls it cites and every lookup
  it made. Claude only; read-only tools (Read, Grep, Glob) plus the named
  servers, no shell or writes; only when the writer asks. Stet keeps folder
  paths and server names, never credentials. GitHub repos can be added by
  name: Stet keeps its own shallow clone and refreshes it before each
  lookup, which put `git` on the Rust allowlist, scoped to those clones.

- **Find and replace** (Nov 25, 2026): ⌘F opens a bar across the top of
  the editor (`editor/find.ts`, CodeMirror's `@codemirror/search` with
  Stet's own panel): a match count, match case, Enter and Shift+Enter to
  step, Replace and Replace all, Escape to close.
- **Leave the writer's voice alone** (Nov 25, 2026; the first answer to
  "Stop shaving away the writer's voice"): the critic's rules now say the
  voice and the writer's sense of their reader are theirs. Fragments,
  asides, humor, opinion, first person, conviction over hedging are
  choices, raised only when the brief's audience would misread them or the
  house guide rules them out, and the reader asks for no more precision
  than that audience needs. A copy note is an error (typo, agreement, a
  term spelled two ways) or a break from the house guide; passive voice
  and other unstated style preferences are no longer notes. In a thread,
  the writer has the last word on voice and tone. Judge it by use; log
  what still grates in `wrong-notes.md` under taste.

- **Talk it through** (Dec 9, 2026; see `plan-talk-it-through.md`): a third
  tab in New pass (also in the pass menu) for talking the draft over
  before any pass: paste call notes, think out loud, get options with
  their costs. When it settles, Stet plans up to three passes of fixed
  points, the writer changes the plan by replying, and the card coaches
  them through it, handing over the next planned pass as each ends. A plan
  that calls for a rewrite starts the next draft with it. Answers "a
  full-screen conversation with the reader" and "a path through the
  passes", in the card for now.

## Removed

Decided and deleted; in git history if ever wanted back.

- **New post / Publish** (branching, templates, commit, push, PR via `git`/`gh`;
  `packages/repo`). The writer does not publish from Stet. (Committing back to
  an existing PR came later, through `gh` alone; see Built.)
- **Brief interview.** Never used. The brief fields stay.

## Requests

<!-- One line each; expand when it becomes a plan. -->

- **A word count.** Show how long the draft is, counting only the prose (the masking in `prose.ts` already drops frontmatter, imports, JSX and `{…}` expressions), with the count of the selection while there is one. A quiet number, likely in the header beside the file name. (Joel, Dec 1, 2026.)
- **See the post in its native habitat.** Preview the draft as it will look on the site it is written for, by running that site locally: for a company blog post, the blog's own repo, where its MDX components (`<Aside>` and the like) render for real. Likely shape: per research folder or repo, a dev command and the URL pattern for a post; Stet writes the working draft into that checkout (or points the site at it), starts the server, and opens the post's page in a pane or the browser, reloading as the writer saves. This changes a non-negotiable, Joel's to decide: the Rust side spawns only `claude`, `codex`, `gh` and `git`, and a site's dev server is none of those. Open questions: whether Stet runs the server or the writer does and Stet only opens the page; and writing into a clone Stet refreshes with `reset --hard` (`repos.ts`) would lose the draft, so it needs its own checkout or a folder the writer owns. (Joel, Dec 1, 2026.)
- **Stop shaving away the writer's voice, past the prompt.** The prompt change is built (see Built). Still wanted if it is not enough: the reader learning from closed notes which kinds and themes this writer rejects (see "Say why a note is closed").
- **Let the score go up.** The Shape score (4/5) is a spot ranking of one read, and it brings a kind of dread: nothing suggests it will ever become a 5. Today it only changes when the whole piece is read again, which happens when the outline or brief changes or the length moves by 15% (`WHOLE_REREAD_RATIO` in `critic.ts`), and then it is a fresh score that can just as well go down. Wanted: when the writer does something important enough to warrant it (closing a high-severity note, acting on one of the letter's `moves`), the reader re-scores, and a new dot fills in. That would be just wonderful.
- **Remove "Read again" from the pill.** A new Shape pass covers asking for another read. The full reset (read everything from scratch) can live somewhere more hidden, such as the Shape popover beside "Start over…".
- **Close a note when the change lands somewhere else.** A thread where the reader suggested adding or moving something in a distant section stays open after the writer does it, because only notes whose own quoted span changed get revisited (`startRevisit` → `revisitNotes`). Wanted: the reader notices the change wherever it landed (it proposed the place in the thread) and closes the note, or offers to.
- **Make closing a note feel earned.** When the writer has made a change and the reader agrees the note is settled (in its thread or a revisit), offer the close right there: a "Done" button at the end of the reader's reply, or the existing Done glowing in mint, with a small satisfying check when it lands. Today Done is a small gray text link that is easy to miss, so finishing a note feels like nothing happened.
- **Subtler motion.** Small animations that show what changed: the reading brace (`reading.ts`) drawn in from its cusp outward instead of appearing whole; the pill's note count turning its `MessageSquare` into the `X` when the margin opens, rather than swapping icons (`ReaderPill.tsx`).
- **A "Hacker News well-actually" pass.** A starter chip for a new Shape pass (`FOCUS_STARTERS` in `ReaderPill.tsx`), alongside or in place of one of the four there now: find every place a pedantic Hacker News commenter would "well, actually" the piece, so the writer can shore those up before publishing. A writer who tried Stet runs this check on all her drafts. It overlaps "Only claims that need checking", which it could replace. (A writer, via Joel, Nov 18, 2026.)
- **Say why a note is closed, and let the reader learn from it.** Done is the only way to close a note today. Wanted: a few ways to close one that mean different things: "Wrong" (the note misreads the draft), "Agree to disagree" (it's a fair point, but the writer is going a different way), and the existing reply to hash it out. The reader should then adjust: if the writer keeps rejecting one kind or theme of note (style, say), it raises fewer of them, at the note level and for whole themes. "Agree to disagree" needs more nuance than "Wrong": the point may be fair, it just isn't wanted here. Where it starts today: the reader already gets earlier notes back with their `status` and replies (`PriorNote`), but only for that file and step, and only so it doesn't repeat them; nothing carries across kinds, passes or files. Related: "Stop shaving away the writer's voice" and mining dismissals into an eval set, below. (Joel and a writer who tried Stet, Nov 18, 2026.)
- **Peer review from GitHub, worked like the reader's notes.** Pull the review comments on a post's pull request (line comments and review summaries) into the draft as notes the writer works through the same way: anchored to their lines, Done, Reopen, a thread. They must look different from the reader's at a glance, in a fun way: the reviewer's GitHub avatar on the pin and in the bubble instead of the four dots, their handle on the tag. Where it starts today: Open PR already knows the PR and goes through the writer's `gh` login (`lib/github.ts`); `gh api repos/<o>/<r>/pulls/<n>/comments` gives each comment's path, line and body, and the notes would anchor by line (or by the commented text) rather than by a model's quote. Open questions: whether Done here resolves the review thread on GitHub (a write the writer should opt into), and whether the reader can see peers' comments so it does not repeat them. (Joel, Nov 24, 2026.) Later: sort each comment into Shape-flavored (a person's pass) or Line-flavored (anchored notes at Line), so the writer sees only the kind they're working on (Joel, Nov 25; see `plan-docked-letter.md`).
- **Keep the critique letter beside the draft, and passes with no notes.** The letter (score, what works, what could be improved) and the whole-piece notes live in the Shape popover, which covers the draft, so the writer can never act on them while looking at the prose; in practice they get ignored for the anchored notes. Wanted: the letter docked beside the draft (draft on the left, feedback on the right, the way Joel works with AI feedback today), staying open while he edits. And a pass that raises no anchored notes at all, only the letter and its moves: a creative, intellectual pass on the shape before any detail, the step before line-level commentary. Where it starts today: `ShapePass` would carry a choice like "letter only", the critic would skip the section reads for it (`critic.ts`), and the popover's left column (`ReaderPill.tsx`) is most of a side panel already. AGENTS.md says there is no side panel and no list of anchored notes; a docked letter is a deliberate change to that. (Joel, Nov 24, 2026.) Planned in `plan-docked-letter.md`.
- **Coach the writer through human feedback.** Peer feedback also arrives outside GitHub, in chat threads especially, and it does not fit notes: one message mixes a correction of fact, a section to expand (told as one anonymized incident from start to finish), an angle to decide on (whether to compare the product with its competitors), and stats the reviewer wanted but could not find. Wanted: drop the feedback in, and Stet walks the writer through it one item at a time, as a guided conversation: what this point asks for, where in the draft it lands, what to investigate first (research can look things up), what to decide, and on to the next once the writer has acted on it. Coaching, never wording: the writer still makes every change. Related: peer review from GitHub above, and research. (Joel, from a colleague's review of a draft, Nov 25, 2026.) Planned in `plan-docked-letter.md`.
- **A full-screen conversation with the reader.** A tab or panel (possibly the docked letter's sidebar) for talking with the reader about anything: paste in other feedback or loose thoughts and work on them with it, outside any one note or pass. Today the only open conversations are a note's thread and a Shape pass's. Would carry research and the same no-wording rule as every other thread. (Joel, Nov 25, 2026.) Planned in `plan-docked-letter.md`; the conversation itself is planned in `plan-talk-it-through.md`, in the card for now.
- **Claude only.** The HTTP providers (the gateway, OpenAI, the custom endpoint) and the keychain went on Dec 7, 2026; Codex stays for launch (Joel's call). The original ask: remove Codex, the HTTP gateway, OpenAI and the custom endpoint from Settings (and `providers.ts`, `createCodexCliClient`, `createResponsesClient`), and make the Claude Code login the best it can be: it is all Joel uses. Settings gets simpler for it (see ux-hiccups). This changes a non-negotiable in AGENTS.md, which names the `claude` and `codex` CLIs and keeps HTTP providers with a key as a fallback, and the Rust allowlist (`codex` would go). (Joel, Nov 23, 2026.)
- Collapse or hide the `import` lines in MDX; they are not the work at hand (see ux-hiccups).
- Feed the whole-piece conversation into "Read again".
- Mine dismissals and `wrong-notes.md` into an eval set the prompts are checked against.

### From the replies to the X post (Oct 29, 2026)

- **Voices.** A writer with several clients needs a house guide per client (or per folder), picked per file instead of one guide in Settings. ("deeper on voices".)
- **Fact check.** A read that flags claims the reader cannot verify from the draft, as questions, never corrections. A Shape pass with the focus "Only claims that need checking" now asks for this; a dedicated kind or check would still be sharper.
- **Stet as a language server.** The reader as an LSP so the notes show up in VS Code, Obsidian, Neovim, wherever the draft already lives; the desktop app becomes one client. Would mean `packages/ai` runs under a Node process the editor spawns. ("an AI-powered writing LSP".)
- **Positioning.** "How does it differ from asking an LLM for feedback today?" came up unprompted; the README should answer it in one paragraph: the brief first, notes anchored to lines that survive edits, depth by depth, and a reader that cannot write. Joel's own answers in the thread are the raw material:
  - The guardrail is impassable because it is a harness, not a prompt: a long session eventually forgets "don't rewrite", and the worst case is the rewrite you *don't* notice, the one that reads almost like you, where ownership is lost invisibly. Stet has no code path for it.
  - Feedback takes the shape of the work. High-level feedback (why, who for, flow) reads as a **critique letter** you go back and forth with; sentence-level feedback (clarity, grammar, typos, facts) belongs **inline, as Google-Docs-style comments** attached to the prose. A long chat response is fine for the first and useless for the second, and nobody shapes the feedback by what kind the writer needs right now. That is the depth stepper.
  - Candidate name: the Shape impression as the "critique letter". Worth trying in the popover's heading or the README before inventing new vocabulary.
