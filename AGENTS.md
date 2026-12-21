# Stet

A writing tool where AI critiques and questions but never writes.

## Non-negotiables

- The AI never writes to the document. There is no code path that inserts
  model text into the editor, and no copy or insert control on anything the
  model says; wording reaches the draft only through the writer's keyboard.
  Do not add one. Model output is schema-validated: a list of `Note`s (see
  `packages/core/src/note.ts`), a discussion reply
  (`packages/ai/src/discuss.ts`), a Shape letter whose points may lead
  with questions about the brief (`impressionSchema`), or a research answer
  (`packages/ai/src/research.ts`: facts and the sources they rest on), or a
  talk reply and the plan of passes it ends in (`packages/ai/src/talk.ts`). The reader never writes the brief either: it
  only asks, a question that quotes wording the writer never wrote is
  dropped, a question about the brief never offers answers to pick, and
  only the writer's own reply is saved into it. The reader's guess at who
  the piece is for (`readingFor`) is shown on its letter, never saved. Notes are unasked for, so a note that
  quotes prose the writer never wrote is dropped (`rejectRewrites`). In a
  conversation the writer asked, so the reader may offer a short example
  when asked for wording; the reply is shown as it is, never dropped.
- AI runs only when the writer asks (replies under a note or about a
  Shape point, turning to a point nothing has been said about, a pause
  after changing the passage a point is on, and research, which is slow
  and costly and runs only in answer to something the writer sent, when
  Stet's reply to it names a fact to check), as a critic that reads each step once (each Shape pass,
  and Line). Shape works through points in a floating card; Line's notes
  arrive as pins beside the draft and the reader follows up only on those
  notes as the writer edits (revisits). New concerns wait for "Read again"
  or a new pass.
  The switches are the note count in the reader pill at Line, which shows
  or hides every note's bubble in the margin (⌘⇧M), and the segment beside
  Shape, which puts the Shape card away or brings it out (⌘⇧L).
- `packages/core` and `packages/ai` are pure TypeScript with
  no DOM or platform imports; they are unit-tested without a browser or Tauri.
- The Rust side spawns only `claude`, `codex`, `gh`, and `git` (Joel's
  call; changing the list is his to decide). `git` runs only to refresh
  Stet's own research clones: the exact argument lists in `GIT_ALLOWED`
  (`commands.rs`, mirrored in `packages/ai/src/repos.ts`) and only inside
  `repos/` in the app's data folder. GitHub access goes through the
  writer's own `gh` login, never a stored token. The one exception is the
  updater (`tauri-plugin-updater`, Joel's call, Dec 10, 2026): installing a
  signed update runs the platform's installer (`sh` and `osascript` to swap
  the app on macOS, `msiexec` or the NSIS installer on Windows, `pkexec` or
  `sudo` with `dpkg` or `rpm` for a Linux `.deb` or `.rpm`), and only when
  the writer presses Restart.
- The product is the desktop app. Inference comes from the `claude` / `codex`
  CLIs the writer already logs into (spawned by the Rust side, never a stored
  token). There are no HTTP providers and no API keys (removed for v0.6.0).
  Do not add a server component or a web/mobile build. The one exception
  is Stet Sync (`apps/sync`, Joel's call, Dec 19, 2026): an optional,
  self-hosted server the writer runs themselves (nobody runs one for
  others) that keeps a PR file's session, brief and uncommitted text the
  same on every machine. It stores only ciphertext: the app encrypts with
  the writer's sync secret before anything leaves the machine, and names
  documents by an HMAC of the file's identity. It is never between the
  writer and a model. Its address, its token and the secret are kept in
  Stet's settings on each machine (`Settings.sync`), and the app talks to
  no other server.

## Layout

- `packages/core` — Brief and Note types, quote→range anchoring, Critic
  interface. A critic yields drafts in batches (`AsyncIterable<Draft[]>`) and
  gets its earlier notes back as `prior` with the writer's replies.
  `prose.ts` masks frontmatter, imports, JSX/HTML tags and `{…}` expressions
  so the critic (and the heuristic critic) see only prose; an expression that
  is only a name (`{NUMBER_ACCOUNTS_SUSPENDED}`, `{post.date}`) keeps it as
  `[NAME]`, which the prompt rules say is a value the page fills in, never
  a blank (`findQuote` lets a quote's brackets match the draft's braces); a self-closing
  component alone on a line leaves a same-length `[Name]` marker, and the
  prompt rules say a marker is content the reader sees and the model does
  not, so it never asks the writer to explain what the component covers. `sections.ts` cuts
  a draft at its headings (short ones joined, long ones split at paragraphs).
  `depth.ts` is the writer's two steps, in the order an editor works:
  `shape` (the big picture: why it exists, who it serves, how it
  comes across, and whether its order carries the reader; directed by the
  writer), `line` (the reader leads: clarity and copy). There is no Brief
  step (`docs/plan-implicit-brief.md`): the reader takes what the piece is
  for from the draft and asks only where the draft leaves it unclear. Only Line raises
  notes (clarity and copy; `DEPTH_OF_KIND`, `KINDS_AT_DEPTH`, `atDepth`).
  Shape raises points instead: a Shape read yields an `Impression`, the
  critique letter (score out of five, one sentence, what works, and
  `points`: at most `MAX_POINTS` (4) `LetterPoint`s in the order to work
  them, each one move with the verbatim passages it bears on, never
  wording). Saved notes of the old Shape kinds (purpose, audience, flow,
  question) became points. `SECTION_BUDGET` is per lane (`laneOf`: clarity
  and copy have 3 each, so copy slips cannot crowd out clarity) and
  `WHOLE_BUDGET` (3) is against the piece, and `PIECE_BUDGET` (8) caps the
  open notes across the whole draft; `budget.ts` (`withinBudget`) keeps a
  read's new notes to that, highest severity first, so pauses never pile
  notes up. Sections answer in any order, so each batch weighs the notes
  this run already showed (open, unanswered) again with the new ones, and a
  sharp note from a late section can displace a slight one from an early
  section. `CriticInput` carries `depth`, the writer's `focus` for a
  Shape pass, every pass's `points` so a new letter does not repeat them,
  an optional house `guide` (text the reader judges by), and
  `onImpression`; the heuristic word counts (long paragraph, long sentence)
  run only at `line`.
- `packages/sync` — Stet Sync's client, pure TypeScript on WebCrypto and
  Automerge (its WebAssembly loads only once sync is on, `initSync`).
  `crypto.ts`: one 32-byte secret gives an AES-GCM key that seals every
  chunk (bound to its document) and an HMAC key that names documents.
  `setup.ts`: the setup code (`stet-sync:…`: server, token, secret) one
  machine shows and the next pastes. `doc.ts` (`SyncDoc`): a file's
  document is a flat map of entities, each an opaque JSON string at the
  root (never under a shared map, which two machines would each create),
  plus the draft as Automerge text; `write(before, after, text)` records
  only what changed since `before`, so a key another machine added and
  this one has not shown is never removed. `client.ts` (`SyncedFile`):
  the local copy in the data folder is what Stet works from; changes
  push 1.5 s after they settle (`saveSince` the server's mirror), a long
  poll brings in other machines' chunks (`beforeRemote` lets the app write
  what it holds first), and past 200 chunks a machine catches up and
  folds them into a snapshot. `SyncedLog` is the append-only log a
  synced recording goes to.
- `packages/ai` — model clients (the `claude` and `codex` CLIs), schemas, prompts,
  providers, `discuss.ts` for per-note and whole-post conversations,
  `point.ts` (`pointTurn`) for working one Shape point with the writer
  (a brief point, `PointSubject.brief`, is told a reply that answers it
  becomes that part of the brief, and never carries `choices`), and
  `talk.ts` (`talkTurn`, `proposePlan`) for talking a draft through and
  planning its passes.
  `critic.ts` reads Shape once, the whole piece in one call
  (`SHAPE_INSTRUCTIONS`: the shared rules, editorial lenses, reason to
  exist, understanding of the reader, credibility, a human perspective,
  earned confidence, order, visible value; `shapeInput` adds the focus and
  the points already raised), returns `impressionSchema` to
  `onImpression`, and raises no notes; a point's passage the writer never
  wrote is dropped and the point kept. The letter also says whom it read
  for (`Impression.readingFor`, from the brief where the writer answered
  and the draft otherwise) and asks `unclear`: at most `MAX_BRIEF_ASKS` (2)
  questions about the purpose, audience, promise or flow, only where the
  draft leaves one open and the feedback depends on it. They lead the
  letter's points as `LetterPoint.brief` / `Point.brief`, outside
  `MAX_POINTS`; one that offers wording, or asks about a part the writer
  answered without quoting the draft disagreeing, is dropped. Line reads
  hear the latest letter's `readingFor` beside the brief (`briefToText`). The letter is remembered by brief,
  guide, focus and draft. At Line it reads a draft a section at a time in
  parallel (up to 4 calls), each call carrying the entire draft with that
  section marked between `SECTION_BEGINS`/`SECTION_ENDS` lines so notes on
  one part can see the rest; it remembers sections it has read so a pause
  while typing costs one call. A short piece is one read. `fresh` forgets
  all of it. `prompts.ts` holds `SHARED_RULES` (every read: never wording,
  judge against the brief and the house guide, the voice and the writer's
  sense of their reader are theirs, MDX markers) and the note rules on top
  (`criticInstructions()`: a stylistic choice is not a note unless the
  brief's audience would misread it or the house guide rules it out, a
  copy note is an error, never a style preference the guide does not
  state; a note makes one move, a question or a change, never both, in at
  most two sentences of about forty words; then what to look for at Line,
  the kinds, the note cap; `SECTION_INSTRUCTIONS` caps a section read at
  its budget). The house guide goes after the brief, then at Shape the
  writer's focus for the pass (`focusToText`: hold to it, raise nothing
  outside it, honour a number). The reader only hears about prior notes at
  Line. Notes of another step's kind are dropped.
- `apps/app` — Vite + React 19 frontend with CodeMirror 6. Components are
  function components with hooks, styled with Tailwind 4 utilities inline.
  `app.css` holds the `@theme static` tokens, base `button`/input styling,
  the `.field`/`.brief-input`/`.brief-blank` component classes, and the CodeMirror `.cm-*`
  overrides. Stet looks like paper and ink with one accent color
  (`--color-accent`, mauve; `accent-soft`/`accent-deep` derive from it in
  oklch) that marks everywhere the critic has been: pins, the pill, the dotted
  underline on quoted text, counts, the wordmark's dots. A second color,
  mint (`--color-done`, `done-soft`), marks only what is done: a closed
  note's check, and a finished update (the bar saying a new Stet is
  ready or that this one is newest, and its Restart). Use the token
  utilities (`bg-wash`, `text-accent-deep`, `text-warn`, `text-caution`…),
  never raw hex in components or CodeMirror themes (the draft's markup
  colors are tokens too: `faint`, `attr`, `string`, `function`). There is a
  dark theme: `:root[data-theme='dark']` in `app.css` redefines every
  token (the same cool gray turned down, pale ink; `accent-soft` turns a dim tint and
  `accent-deep` a pale ink on it, so a filled accent button dims on hover
  instead of turning `accent-deep`). A new token needs its dark value. Fonts are bundled under `public/fonts/`
  (Manrope for everything but the draft, wordmark and app icon included, and
  iA Writer Duo for the draft by default; both OFL). Icons come from `lucide-react` (and `lucide` inside CodeMirror
  widgets); no unicode glyphs for controls. `src/lib/Wordmark.tsx` is the
  logo: "stet" over four dots that animate while the critic reads. The app
  icon (Manrope 600 "s" over three accent dots) is generated from
  `src-tauri/icons/source.png` with `tauri icon`. macOS alone expects the
  rounded square inset to 824 of 1024 px with a transparent margin, or the
  Dock draws it larger than its neighbours, so `icon.icns` comes from
  `source-macos.png` (the same art at 824 px, padded) instead:
  `tauri icon src-tauri/icons/source-macos.png -o /tmp/icn` then copy only
  `icon.icns` over.
  Shared dialog pieces live in `src/lib/Dialog.tsx`.
  `src/editor/` holds the CodeMirror pieces: `syntax.ts` (Markdown/MDX + YAML
  frontmatter highlighting), `find.ts` (find and replace: CodeMirror's own
  search with Stet's bar across the top, ⌘F, a match count, match case,
  Replace and Replace all; matches are a warm highlighter tint, never the
  accent), `contextMenu.ts` (right-clicking either draft opens Stet's own
  native menu, `platform.contextMenu`: Ask Stet about this passage while
  asking is on, Cut, Copy, Paste, Select All, Find…, never the system's
  Writing Tools; Option-right-click on macOS, Shift elsewhere, opens the
  system menu whole; Linux keeps the system menu, which has no writing
  tools. The working draft is spell checked, with autocorrect off; on macOS
  `lib.rs` registers WebKit's "Check Spelling While Typing" as on, since it
  ships off), `preamble.ts` (frontmatter and the MDX
  `import`/`export` lines start folded, each under one quiet line such as
  "3 imports, 1 export" that unfolds on a click; an unfolded one shows a
  "Hide" pill after its first line that folds it again), `reading.ts` (a curly brace in the left margin spanning
  the section the model is reading right now, a label at its cusp that is
  usually "reading…" and now and then something playful like "taking a gander…",
  drawn in a CodeMirror layer so nothing shifts; the ranges are mapped through
  edits and a range keeps its label across re-reads), `notes.ts` (note anchors mapped through edits
  like comments in a shared document: editing inside a quoted span keeps the
  note on it and the bubble marks it "edited"; only deleting the whole span
  makes it stale, and pasting that text back anywhere (cut and paste, a
  drag) brings the note with it, in the status it had (`reattach`,
  `NotesState.lost`). The same observation raised again on the edited span keeps
  the note's id, so its replies and dismissal survive. Drawn as a right-hand
  gutter of pins whenever feedback is shown; a pin whose notes are all
  closed is a mint check). The anchored notes are never in a side panel
  or a list: they live in the editor, as `NoteMargin`
  (`NoteBubble.tsx`): a bubble per line with notes, laid over the editor's
  own margin (the `.stet-bubbles` class pads the scroller by `BUBBLE_STRIP`),
  level with its line and right after its pin. By default only the line
  whose pin was clicked has a bubble, open in full; the pill's note count
  is a toggle (`marginOpen`, kept in `marginStore.ts`, off until the writer
  turns it on) that shows every line's bubble collapsed to the first note's
  tag and opening line, and clicking one opens it. An open bubble is capped
  at 60% of the editor's height and its notes and thread scroll inside it
  (`.stet-scroll`, a scrollbar that stays drawn). Bubbles never overlap:
  each sits at its line or under the one above, and the open one stays at
  its line (higher only when it would run past the editor's foot, and
  only while its line is in sight; once the line scrolls below the foot
  the bubble goes with it) and pushes the ones above it up (heights are measured in a
  layout effect, so positions are set after render). A line scrolled off
  the top takes its bubble with it; nothing is clamped to the top edge.
  The draft has half a screen of room below its last line, so even the
  last note's line scrolls up to the middle.
  App computes line tops from the pin gutter's rect and re-renders
  the margin on every layout tick while feedback is shown. One bubble is open at a time, and
  Done closes it once every note on its line is closed. A thread scrolls only
  its own box to show a new message, never the editor (`revealInScroller`). The note
  card itself (`NoteCard.tsx`: `NoteSection` in a bubble, over a
  `NoteContext`): the kind tag,
  colored by severity (`severityTag`: high reads as a warning, medium as a
  caution, low in the accent), the quoted words under it, then the body; no
  colored edges. A closed note (`isClosed`: the writer marked it Done, a
  `dismissed` status, or the reader resolved it) never disappears: it stays
  beside its line in light gray, its tag a mint check and its kind, its
  thread still readable, and Reopen puts it back. Only open notes are
  underlined, counted, or held against the budgets. A note
  whose span is being revisited reads "reading again…" in place of "edited".
  In a `Thread`, what the reader says sits on plain gray (`--color-bubble`),
  its Markdown drawn (paragraphs, lists, bold, italic, `code`; `Markdown`
  in `Thread.tsx`), signed with the wordmark's four dots (`Dots` from `Wordmark.tsx`; they
  animate while a reply is pending), and what the writer says on the accent
  with no label.
  Everything else about the reader lives in `src/lib/ReaderPill.tsx`, the
  reader's dock in the top right corner (always visible; there is nothing
  at the draft's foot; "the pill" below means this dock). It is one box,
  always the card's width (the writer drags its left edge, 340 to 760 px,
  kept for every file in `marginStore.ts`; the scroller leaves a strip that
  wide plus `CARD_GAP` on the right, `--stet-strip`, so the draft centers in
  what is left), whose first row never changes; opened (the
  chevron at its end, ⌘⇧L, or stepping) it grows a body under that row for
  the step at hand: the Shape card at Shape (`shape`
  prop), a short note count at Line, or the brief over either while it is
  open (`briefOpen`). The row is a two-step
  stepper, Shape · Line (while Shape is the
  step, the pass's score dots and "Point 2 of 4" sit right after it and
  toggle the Shape card, also ⌘⇧L), at Line only the count of open
  anchored notes (the margin toggle, also ⌘⇧M; it
  reads "Hide notes" with an X while the margin is open; there is no other
  feedback switch, pins and underlines are always drawn), and "Read again"
  (which drops to its icon whenever the row would otherwise clip a label),
  which reads "Read failed" in the warn color with the error on hover when
  the last read threw ("Sign in again" when the CLI's login ended and
  "Limit reached" when the plan's usage ran out, with the one step on hover:
  `cliTrouble` in `packages/ai/src/cli.ts`, `failureLabel`). The header carries nothing about the reader: the
  wordmark's dots animate while it reads. The header only names the
  file: the name (with " •" while unsaved), the draft, its word count
  (prose only, `proseOf`; "49 of 291 words" while there is a selection;
  `onWords` from `Editor.tsx`), the PR's repo and branch, and Commit only
  while there is something to commit. Every
  command and shortcut is in the native menu bar
  (`platform/tauriMenu.ts`, built from the webview with Tauri's menu API
  and set once; App's `menuActions` are what each item calls, and
  `platform.menu.update` enables Commit, Open PR on GitHub, Export Session… and Earlier
  Draft and fills Open Recent): Stet (About, Check for updates…,
  Settings… ⌘,, Hide, Quit),
  File (New ⌘N, Open… ⌘O, Open PR… ⌘⇧O, Open Recent, Save ⌘S, Commit to
  Branch… ⌘⇧C, Pull from Branch, Open PR on GitHub, Export Session…, Replay
  Session…, Close Window), Edit (Tauri's own
  Undo, Redo, Cut, Copy, Paste, Select All, which the draft needs, and
  Find… ⌘F), View (Brief ⌘⇧B, Reader Card ⌘⇧L, Notes in Margin ⌘⇧M,
  Earlier Draft ⌘⇧D, Read Again ⌘R, Full Screen), Window, and Help (Show
  welcome screen, the first-run screen again). On Windows
  and Linux Settings and Quit sit in File and Check for updates… and About Stet
  (with the version, passed in since only macOS fills it) in Help.
  The chosen CLI's login is looked at on launch, every six hours, and
  when the window comes back (`checkLogin`, no model call); a bar over
  the draft, in the caution color, says when a Claude login ends within
  three days or either CLI is signed out, with the one command that fixes
  it (`loginWarning` in `packages/ai/src/cli.ts`). OK hides that message
  until it changes, and signing in again in a terminal clears it.
  Stet updates itself (`tauri-plugin-updater`, `platform.checkForUpdate`):
  a few seconds after launch and twice a day it quietly looks for a newer
  release (`latest.json` on GitHub's latest release, signed with the
  updater key whose public half is in `tauri.conf.json`) and downloads it;
  a bar over the draft then says "Stet 0.7.0 is ready" with What's new?
  (the release's page on GitHub, in the browser), Restart and
  Later. Restart asks about unsaved edits like Quit, writes the session,
  installs, and relaunches (`installUpdate` in App). A quiet check that
  fails says nothing; Check for updates… says how it went. Quit (⌘Q) is Stet's own item that closes the window, and closing it
  any way asks Save, Don't save or Cancel when the draft has unsaved edits,
  as New, Open, Open Recent, the sample and Open PR do (`leaveDraft`,
  `platform.onWindowClose`). The window opens maximized on the first
  launch and where it was left after that (`tauri-plugin-window-state`,
  `maximize_first_launch` in `lib.rs`). With a menu, App's own key
  handler stands down so a key never fires twice; the browser build has
  no menu, so it keeps that handler and shows Open, Save and a Settings
  gear in the header. The stepper sets
  `Session.depth` (per file, new files start at `shape`; saved Flow is
  Shape now, Sentences and Copy Line); stepping to Shape or Line reads there
  at once, stepping to Brief reads nothing. Notes of other steps are
  hidden, not deleted (`NotesState.depth`, `shownNotes`, `visibleAt`; the
  pill, pins, bubbles and the count all filter by them).
  Shape has passes (`ShapePass` in `sessionStore.ts`: a `focus` in the
  writer's words, empty for the editorial read, its `impression`, and its
  `points` (`packages/core/src/point.ts`: what would raise the piece, in
  order, each with the `spots` in the draft it bears on; built from the
  letter's points by `withLetter`, their spots found in the draft by
  `anchorSpots`, and on load every saved Shape note becomes
  a point with its id and thread, `notesIntoPoints`; see
  `docs/plan-docked-letter.md`);
  `Session.passes`, never empty, and `Session.activePass`). Every pass shares
  the draft's conversation (`TALK_KEY`; old `piece:` threads join it on load), a
  `Thread` under the letter and on the rewriting face ("Ask Stet about the
  rewrite…"), and the reader hears every pass's points so a new pass does
  not repeat them. In a later draft that conversation (and a lookup from
  it) also carries the draft set aside and the feedback the new one
  answers (`Rewrite` in `discuss.ts`, `rewriteOf` in App), so the writer
  can weigh what to carry over before the comparison read would say it
  was lost. With that conversation under it, the face above keeps its
  room and only the conversation scrolls, its box at the foot (`Thread`'s
  `fill`). Selecting text in the earlier draft's pane, or in the working
  draft while at Shape, shows an "Ask Stet" chip under the selection
  (`editor/ask.ts`, a CodeMirror tooltip) that quotes the passage over
  that box (`DiscussionMessage.about`).
  Shape lives in `ShapeCard.tsx`: the dock's body at Shape, at the top of
  the right-hand strip where Line's bubbles sit, over no scrim, the draft
  still editable. It shows while `cardOpen` (stepping brings it out; the
  dock's chevron, its Shape segment, and ⌘⇧L put it away and back) and has two
  faces, one at a time (`cardFace` in App). A person's feedback longer
  than `LONG_FEEDBACK` starts folded to four lines with "Show all they
  wrote" (`Feedback`). The letter: the writer's
  request in full ("You asked: …"), the summary, "What works", and "What
  would raise it, in order" (each point clickable), then one button, Start
  with point 1, or Pick up at point N once started (`ShapePass.current`,
  `currentPoint`). A point: its text, Stet's latest message about it
  (earlier ones fold behind "Show N earlier messages"), at most one next
  step, and one reply box ("Ask Stet, or say what you changed…"). Each point keeps its own thread, keyed by its id (an old
  note's thread came with it). The point is worked by `pointTurn`
  (`packages/ai/src/point.ts`, `talkPoint` in App): Stet opens a point
  nothing has been said about (what the reader runs into, the first move);
  after a pause (`IDLE_MS_AI`) in which the writer changed the passage in
  hand (`touchPoint`, once per change), or on Check now, it judges that
  passage as it reads now, saying what the change did well before what
  remains; and it answers replies. A reply carries at most one suggestion,
  which is the card's next step: `offer` (Take me there: verbatim words of
  the next passage, one of the point's spots or a new one where the same
  thing recurs, kept only when the words are in the draft; "One more thing…
  Ready to jump there?"), `suggestLookup` (a lookup, which runs at once), or `choices` (two
  answers to a decision, sent as the writer's reply). Otherwise the card
  shows only Check now and Show me where. When Stet finds every place works it marks the
  point done ("Stet marked as Done") and the card offers Next point. Mark
  done in the menu closes it whatever Stet thinks; Stet says once what the
  reader would still run into and accepts it. Each point that closes,
  either way, has Stet score the draft again (`rescore` in
  `packages/ai/src/point.ts`, `rescorePass` in App): one small call that
  returns the score, the summary sentence, and below 5 what holds it
  there (`Impression.held`: one move, never wording), judged on the draft
  as it is now against the scale first (the old score is where it
  started, not where it must stay; copy slips never count at Shape); the letter's "What works" and its points stay, and a fresh
  letter comes from a new pass. A later close cancels an earlier re-score
  still at the model. A dot that fills in as the score rises pops in
  (`stet-dot-fill` on `ScoreDots`, keyed by pass so switching passes does
  not animate). Unasked wording in a turn is
  replaced by a plain line; asked-for wording is shown as it is. Without a model it shows Mark done in place of Check now. Opening a point scrolls the draft to its spot in hand
  (`Point.at`) and marks it with the reading brace, mirrored into the
  right margin so its cusp and its label "here" face the card (`setHere`
  in `reading.ts`, mapped through edits and growing with typing at its
  edges).
  The words at the mark become the spot's quote as the writer edits
  (`keepHere`), so the spot is found again later. The header names the pass by the reader's short
  label for the writer's request ("Pass 2 · Honesty and
  bookmark-worthiness": `label` in `impressionSchema`, asked for only when
  there is a focus and kept on `ShapePass.label` from the first letter; the
  request itself until then; the score dots and "Point 2 of 4" are in the dock's row above); a row of
  segments under it shows each point's state and goes to one on click (the
  points are not listed anywhere else). The header has two menus. The
  title opens the pass picker. Picking a planned pass resumes its open
  point or starts the first unfinished one. Its overview shows the focus
  and points even before scoring. Other passes open on their letter.
  The picker shows the passes with work left first; the passes a
  conversation planned together under "Planned in your conversation"
  with Open the conversation (the plan face, which leads with the plan's
  reasons and folds the conversation above it), or one "Conversation with
  Stet · N messages" row for one that planned nothing yet; other finished passes, folded under "N finished"
  once there are three; New pass…; and Earlier drafts, one row each that
  unfolds to its passes, read only. The ⋯ in the corner holds what to do
  now: Read the letter, Skip this point for now and Mark done (or Reopen)
  while on a point, then Compare with Draft N, Start draft N…, and Start
  over….
  `Reader.tsx` lists three places: Write, Shape and Line. Conversation and the optional brief live inside Shape, never as navigation items.
  "New pass" is one box, with no modes to pick (`docs/plan-one-box.md`):
  "What’s on your mind?" over a reply box ("Ask for a read,
  paste feedback, or think out loud…"), a few starter chips written by
  the app (`FOCUS_STARTERS`) that read at once, and Editorial read.
  Anything typed goes to Stet as a turn of
  the draft's one conversation (below), and the turn says what Stet made
  of it: a message that only asks for a read (`DiscussionMessage.read`)
  reads for the writer's words at once; one that pastes someone's
  feedback (`DiscussionMessage.feedback`: whose, and their words from
  where they start in the message, so the writer's own line stays out)
  names what they asked for and offers two replies, Go through them one
  at a time and Talk them over first ("Go through Wendy's points" stays
  offered until her pass exists). Going through them splits it into
  points in their order, each with the passages it bears on (`splitFeedback` in `packages/ai/src/feedback.ts`,
  `startReview` in App; at most `MAX_FEEDBACK_POINTS`); it does not judge
  the feedback or add its own, and drops a point that hands over wording
  nobody wrote. That is a person's pass (`ShapePass.source`): its letter
  face quotes what they wrote and lists "Dana’s points, in order"; it
  has no score (a person icon, `PassMark`, where the dots go, and the
  pill reads "Dana · Point 1 of 4"), the model never reads for it, and
  Stet works its points as the person meant them (`PointSubject.from`).
  A person's pass is Shape only.
  Anything else is that conversation (also in the pass menu, so it works
  before a brief; the card and pill read "Talking with Stet") (`talkTurn` in `packages/ai/src/talk.ts`, `talk` in
  App; one per draft, `TALK_KEY` in `Session.discussions`): the writer
  pastes notes or thinks out loud, and replies run as long as the question
  needs, laying out options with their costs. When Stet judges it settled
  it asks (`ready`), and Plan the passes waits under its reply. The writer can also use Plan the passes before Stet asks, or ask in words (`plan` in `talkSchema` calls `proposePlan`). A read finishing never turns the card away from the talk, and a new message from New pass joins the draft's one conversation rather than starting another. `proposePlan` returns
  a `Plan` on its reply (`DiscussionMessage.plan`): why this order, at
  most `MAX_PLAN_PASSES` (4) passes of at most `MAX_POINTS` points with
  their verbatim passages, one sentence per part of the brief the talk
  settled differently (only parts the brief has; Open the brief), and,
  when the talk landed on a different piece, why it is a rewrite. A point,
  nudge, or reason that hands over wording nobody wrote is dropped. The
  plan face's box ("Change the plan…") asks for it again. Start Pass 1
  (`acceptPlan`) makes planned passes (`ShapePass.plan`): their points are
  fixed, the model never reads for them, and `scorePass` scores one on
  its own focus only (the plan's other passes are named and left out),
  the first time a point of it opens and each time one closes, so a
  worked planned pass can reach 5. When a planned pass ends, the card
  offers "On to Pass N" first (`nextPlanned`), and never "What keeps it at N": a planned pass ends when its points are done, and after the last one On to Line comes first. A rewrite plan offers
  Start Draft N with this plan: the new draft keeps the talk, its passes
  are the plan's, and the comparison read judges it against the plan (a
  `plan` `Yardstick`). A file's first
  pass asks the same question before the model reads (`ShapePass.unasked`;
  the pill reads "What should it read for?"), with "Editorial read" as the
  empty answer. A new letter turns the card to it. Once every point is done the
  letter face opens on the score now, the sentence, "What keeps it at 3"
  with Work on it (`addPoint` makes it the pass's next point and opens
  it), and the way on; the last point's face offers the same, and while
  the re-score is at the model the card says "Scoring the draft again…"
  instead of the old reason. Once a comparison pass exists, a new pass
  no longer offers to compare again (the menu still does); the letter as it first read folds under one line.
  When every point is
  done the card offers New pass and On to Line; when Stet's own pass also
  scores 5 (`passDone` in `sessionStore.ts`) it reads "This pass is done"
  in mint, naming the first other pass with a point still open and
  offering to go there, and only once no pass has one (`isReady`) "Ready
  for Line", On to Line first, and the pill says so. A pass whose request
  names a length ("cut to about 2,000 words", "cut it by 500 words":
  `lengthGoal` in `packages/core/src/length.ts`) keeps the word count it
  asked to reach (`ShapePass.target`, fixed when the pass began); the
  Shape read and each re-score are told the draft's count and the gap
  (`lengthToText`), are asked for the largest cuts first, each point
  saying about how many words it frees, and a draft still over its target
  scores at most 4, its re-score's held saying how much is left. A letter may raise no
  points: a made-up point costs the writer more than none, and a 5 has
  none. At Line, once the model has read against the brief as it stands
  and no note is open, the pill's count reads "Ready to publish".
  "Start over…" asks once
  inline and then forgets every note, pass, and conversation in the
  working draft (earlier drafts stay), goes back to Shape, and asks what the new first pass should read
  for, then reads fresh (`startOver` in App; the brief stays).
  Drafts (`docs/plan-drafts.md`; `lib/drafts.ts`): a file has a
  working draft and the drafts set aside before it (`Session.drafts`,
  `Session.draft`, `Session.answers`, `Session.pane`; a session from
  before drafts is Draft 1). "Start draft N…" in the Shape card's menu,
  or under a finished pass, asks which passes the new draft answers,
  and whether to start from this draft's text or a blank page (frontmatter
  and imports kept, `preambleEnd`; the default when it answers feedback
  flagged as a rewrite), then `startDraft` keeps the working draft as it
  stands (text, notes, passes, conversations, what was read) and starts
  the next clean with that text and a first pass that asks what to read for; the brief
  carries over. Until that first pass is asked, the card shows what the
  new draft answers (a person's words and points, or Stet's letter and
  points, from the last draft) while the writer rewrites, under one row
  ("Theo's review · 5 points") that folds it, open until the writer first
  talks with Stet; the conversation under it folds the same way
  ("Talking with Stet"). Once the draft has moved on, Stet offers the
  comparison once as the conversation's last word (Compare, or Not yet,
  which leaves it in the menu; `Thread`'s `footer`). The pass header is
  only a ⋯ menu in the corner then, with "Have Stet read Draft 2 fresh…"
  and Compare; Read again is gone from the pill, since nothing reads the
  new draft until the writer asks. The pill reads "Rewriting". The header reads "Draft 2" beside the file name, joined to the Draft 1 toggle. The
  last draft sits read only beside the working one from the start
  (`DraftPane.tsx`: a second CodeMirror view, `EditorState.readOnly`,
  a size smaller in muted ink, ⌘F works, no pins or braces), opened
  where the writer was; its X, the header's Draft 1 button and ⌘⇧D put
  it away and bring it back. It takes a third of the room left of the
  card strip (at least 320 px, `PANE_MIN`), a drag handle sets the
  width per file, and the working draft keeps 56ch (`DRAFT_MIN`) and centers between
  the divider and the card. The draft column's measure is the line width
  in Settings (72ch by default) until the
  writer drags either of its edges (it grows on both sides, centered;
  `--stet-measure`, kept for every file in `marginStore.ts`; a double
  click puts the line width back); below that
  the pane is a tab at the left edge that overlays the left half while
  in use. The two scroll on their own. The card's menu lists each
  earlier draft's passes, shown read only as they were. Earlier drafts
  are never read again.
  The comparison read (`packages/ai/src/compare.ts`, `compareDrafts`,
  `compareNow` in App): once the working draft has moved on from the
  last one (more than `MOVED_WORDS` words changed, `wordsChanged`, and that much prose of its own), the
  card's first question offers "Compare with Draft 1"; the menu always
  has it. One call reads both drafts (as prose), the brief, the guide,
  and the feedback the draft answers (`Session.answers`: a person's
  words whole, or Stet's letter with its points and their state), and
  returns the new score and sentence, `answered` (each ask: met,
  partly, or not), `lost` (what the old draft did well, quoting it),
  `added` (at most `MAX_ADDED` new problems), and ordered points. A
  passage not in the draft it should come from is dropped, the item
  kept; an item handing over wording is dropped; a 5 has no points. It
  becomes a pass (`ShapePass.compare`, "Against Draft 1"; the model never
  reads for it again), whose letter shows both scores and those
  sections, and whose points are worked like any other. A point that
  recalls the old draft (`Point.was`) marks that passage in the pane
  with the brace labeled "was" (`setHere` takes a label) and opens the
  pane; Stet hears it as what the earlier draft had.
  The bridge: `splitFeedback` also says when a person's feedback asks
  for a different piece rather than changes in places (`rewrite`, one
  sentence why, kept on `ShapePass.source.rewrite`; a reason that hands
  over wording is dropped). Their pass's letter then offers "Start draft
  N against Theo's review" above the points, which opens the usual
  start-a-draft question with their pass checked; the points stay
  workable in this draft instead.
  Settings (`SettingsPage.tsx`) fills the window over the app: Cancel and
  Save in its header, the categories down the left (Model, House guide,
  Research, Appearance, Meet your readers, Sync, and This file while the draft has a file), each with an icon
  and a one-line summary of what is set, and the chosen category's
  settings on the right. On a narrow window the categories run across the
  top and scroll sideways. Every category edits one snapshot that Save
  keeps and Cancel or Escape drops; it opens on Model.
  Appearance holds the theme (`Settings.theme`: Light, the default, Dark,
  or Match system; `lib/theme.ts` sets `data-theme` on the root and follows
  the OS for Match system; picking one in Settings shows it at once and
  Cancel puts the saved one back; it is mirrored to localStorage so an
  inline script in `index.html` paints it before the app loads) and the
  draft's type (`Settings.draftFont`, `DRAFT_FACES` and `LINE_WIDTHS` in
  `settings.ts`): the face of the draft and of the quotes on notes (iA
  Writer Duo, the default, Manrope, the system serif or mono, or a font
  installed on the computer by name, flagged and falling back to Duo when
  it is not installed), 13 to 24 px, and the line width (Narrow 60,
  Medium 72, the default, Wide 90 characters), with a live sample. App
  sets `--font-prose`, `--draft-size` and `--draft-width` on the root; the
  interface stays Manrope.
  This file has "Reset this file…" for the open file: after asking once
  inline it forgets every draft, pass, note, and conversation (`startOver(true)`);
  the text as it stands becomes Draft 1 and the brief stays.
  It also has "Record this session" (desktop only, off by default, kept per
  file and applied at once; `lib/recorder.ts`): from then on every model call
  is written with its exact request and the raw output before the harness
  filters it (`recordingClient` and, for lookups, `recordingRunner` in
  `packages/ai/src/record.ts`; the call's kind is its schema's name), the
  draft as each call read it (full text the first time, then a `splice`
  against the last snapshot; `draftAt` names it), every edit to the working
  draft with its time, CodeMirror `userEvent` and changes (`edits` lines, a
  burst of typing per line; `Editor`'s `onEdit`), what the writer copied or
  cut anywhere in Stet (`copy` lines), and what the writer and Stet did
  (`writer`, `stet` lines), one JSON object per line under `recordings/` in
  the app's data folder, each carrying `h`, a SHA-256 over the line and the
  `h` before it (`RECORDING_FORMAT` 3; format 1 recordings still replay,
  and new lines chain on from them). Text Stet Sync brings in from another
  computer is a `sync` edit (`replaceDoc`'s `from`, the `fromDisk`
  annotation); a synced file's recording joins each computer's sittings,
  and replay plays every sitting's own copy of the draft together in time,
  giving synced text the marks it has in the log that produced it (matched
  by text, so the computers' clocks may disagree) and following each
  computer's hash chain on its own. A reset keeps it. File ▸ Export
  Session… writes it out as `<name>.stet-session.jsonl` with the session
  and brief as they stand on the last line (outside the chain). It exists
  to replay real sessions against changed prompts, and as a provenance log:
  File ▸ Replay Session… (or Replay… under the checkbox; `ReplayPage.tsx`
  over `lib/replay.ts`) plays the draft back keystroke by keystroke, each
  character marked by where it came from, and checks each paste against
  the session: the writer's own text (the draft, an earlier draft, text
  deleted earlier, or a copy from the draft) first, then every model output
  before it, else it matched nothing. It also opens an exported session
  file. The page and `docs/provenance.md` say what it cannot show: the
  writer's computer writes the log, so it is evidence, not proof, and it
  covers only what happened in Stet. Nothing is sent anywhere.
  Its House guide holds an optional guide (`HouseGuide`: a file the writer
  picked, re-read from its path before each run on desktop; `readGuide`).
  Per-note replies use `Thread.tsx`. Every reply box is its `Composer`:
  three lines tall, growing with the text up to `COMPOSER_MAX_PX` and
  scrolling past it, with a round Send arrow at its bottom right, inside
  the box and dimmed while it is empty; Enter sends, Shift+Enter breaks the line. As it grows into a filling
  thread's room, the messages move up with it, so the last one is never
  under it.
  Research: its Research category lists sources (`Settings.research`,
  `ResearchSources`: folders the writer picked, usually local clones of
  repos; GitHub repos by `owner/repo` (`parseRepo`), which Stet clones
  itself (`repos.ts`: a shallow `gh repo clone` into
  `<data>/repos/<owner>/<repo>` the first time, then `git fetch --depth 1`
  and `reset --hard FETCH_HEAD` with `gh` as credential helper before each
  lookup, `syncClones` in App; a clone that cannot update is read as it
  is) and passes to `research()` as `clones`, read like folders; and MCP
  server names from their own Claude Code setup outside any
  project; the server box autocompletes from `claude mcp list`, read once the first time it is focused). Stet keeps paths and
  names, never credentials. There is no Look it up button: a
  reply decides; `research()` in `packages/ai/src/research.ts` runs `claude -p`
  directly (Claude only, whatever the provider for notes, and off unless
  the Claude Code login is chosen) with `--tools Read,Grep,Glob` (none when
  there is no folder), `--add-dir` per folder, `--allowedTools
  mcp__<server>__*` per chosen server and `--disallowedTools` for every
  other server `claude mcp list` names (a deny of `mcp__*` would beat the
  allow; `mcp__*` only when no server is chosen), `--permission-mode dontAsk`, `--max-turns`, and
  `stream-json` so the tool calls it really made can be listed
  (`claudeResearchArgs`, `parseClaudeStream`). Never a shell, edits, or the
  web. The answer (`DiscussionMessage.research`: cited sources, the lookups
  made, found or not) joins the thread with its sources folded under one
  line ("Research · 3 sources, 8 lookups") that opens on a click, with no copy or
  insert control, and is replayed to later turns as facts. A lookup has its
  own abort and busy state in App (`lookUp`, `researchKey`), so a reply
  elsewhere does not cancel it.
  A conversation or point reply cannot search itself: when the writer asks
  for a lookup, or the answer rests on a fact Stet does not have, the reply
  says in a sentence what it is checking and carries `suggestLookup`, and
  App runs that lookup right after it (`lookUp`; a Stop link ends it). The
  reply prompts are told whether a lookup can run now (`canLookUp`: desktop,
  the Claude Code login, some sources, none running; `lookupRule`); when it
  cannot, the reader names the fact to confirm and answers from what it
  has, never promising a lookup. Replies and lookups are short by default
  (about fifty and eighty words); when the writer asks for more (walk me
  through it, in full, in detail) they answer at the length the question
  needs, and a conversation reply says so (`long`), so it is not sent back
  to be shortened.
  Notes, dismissals
  and conversations persist per file through `sessionStore.ts`, keyed by path
  on desktop (`fileKey`; the brief uses the same key and still finds briefs
  saved under the old name key); saved notes are re-anchored by quote when
  the file is reopened. `recentStore.ts` lists files opened lately; the top
  one reopens on launch and File ▸ Open Recent lists the rest (a file
  that is gone drops off when picked). `critique.ts`
  merges each batch into the editor as it arrives, so pins show up section
  by section. A note stays open until the writer marks it Done; only a
  `mechanical` note (the offline checks) withdraws itself when a run no
  longer raises it. A step is read by the model once
  (`Session.read`, keyed by `readKey`, holding the `briefKey` it read
  against): once it has been, a pause runs only the offline checks and the
  revisits, the way an editor hands back one set of comments and then
  follows up on them. Stepping to an unread step, a new pass, or "Read
  again" reads with the model again. A brief answered since does not: the
  letter's "Reading for" line adds "Read against an earlier brief · Read
  again". The critic is told
  earlier notes are still on screen and to raise only what is new. Alongside each run, `startRevisit` sends the
  open model notes whose quoted span the writer changed to
  `packages/ai/src/revisit.ts` (`revisitNotes`): the reader judges each
  against the text as it is now and answers in the note's thread; a verdict
  of met marks the note `resolved` (a `NoteStatus`), never removes it. A
  reply in a note's thread that the reader calls settled (`resolved` in
  `discussionSchema`) closes the note the same way; either reply carries
  `DiscussionMessage.resolved` and the thread shows "Stet marked as Done"
  under it. A note or reply that finds a problem ends on one move to try,
  specific enough to act on, never the words. Its
  `reread()` is the pill's "Read again": everything from scratch, with the
  earlier notes in mind, and every open model note revisited. The AI critic
  reports the stretches at the model through `CriticInput.onReading`
  (`Reading[]`: section ranges and the whole-piece pass; remembered sections
  are never reported); the loop moves each to where its text sits now and
  `reading.ts` marks their lines (the whole-piece pass draws nothing).
  The model does not read a file until its draft has `READ_MIN_WORDS`
  (150) words of prose (the offline checks still run); the pill reads
  "Waiting for a draft" and the card "Stet reads once there is a draft to
  read". The brief is optional and nothing waits on it. It opens over
  the dock's body (`BriefLetter.tsx`, from View ▸ Brief ⌘⇧B, the card's
  menu, or "Reading for" on a letter;
  there is no sidebar) and Done puts it away: the
  writer finishes "This piece exists because…", "It's for…", "When they
  finish, they'll…", and numbers the flow, one beat per blank (Enter adds
  the next, Backspace on an empty one removes it). Each label sits over its blank, one column at the dock's width; a
  beat's number sits inside its blank. Blanks grow as the writer types and
  refit when their width changes. A brief point (tagged e.g. "Audience",
  its segment dashed) is worked like any point; when Stet marks
  it done after a reply, `talkPoint` saves that reply as the part
  (`answerBrief`), word for word. Questions saved by the old brief review
  (`briefReview`) load as brief points at the head of the active pass, and
  a session saved at the old Brief step opens at Shape. The open file's folder is watched
  (`platform.watchFile`, `editor/reload.ts`): a change made by another tool
  replaces the editor text in place when nothing is unsaved here, otherwise a
  bar above the editor offers Reload or Keep mine.
  "Open PR" opens a post that lives only in a pull request
  (`lib/github.ts`, `PullRequestDialogs.tsx`, `prStore.ts`): `gh pr view`
  lists the PR's Markdown files, the GitHub contents API pulls one from the
  head branch into a working copy under the app's data folder
  (`pulls/<owner>/<repo>/<number>/<path>`), and from then on it is an
  ordinary file by path (Save, Recent, notes, brief). Its `PrFile` record
  keeps the branch, the blob `sha` the copy started from, and that version's
  text (`base`); the header shows Commit (only while the copy differs from
  `base`) and the repo and branch, which open the PR in the browser. Commit
  saves, then PUTs the file to the branch against that sha: one file, one
  commit, no clone. The branch is checked on opening, before a commit,
  whenever the window regains focus, and on File ▸ Pull from Branch (which
  says so when nothing is newer); a check that cannot reach the branch (gh
  signed out, offline, the file moved or renamed there) says so in a bar
  over the draft with Try again, never silently (`prSync`). A file gone from
  the branch is looked for in its history (`findRename`: the last commit there
  that touched the old path, read by `renamedIn`), and the bar offers Follow
  the move, or Pick the new file… (the Open PR list, `OpenPrDialog`'s
  `moving`) when the history does not say: `moveWork` carries the text as it
  is here, the session, brief and recording to the new path, keeping the
  version the edits started from, so the check on opening merges them into
  the branch's text there. When it has moved on, an untouched copy
  just takes the new version; with edits here it is
  merged three ways against `base` (`lib/merge.ts`, `merge3`: paragraphs,
  then words within a paragraph both changed). With nothing both sides
  changed, the merge lands at once and a bar says so (⌘Z undoes it,
  and the base the next commit counts from goes back with the text:
  `prBase` in `editor/reload.ts`, an undoable effect);
  otherwise a bar offers Merge (each passage both changed is kept from both
  sides between git's conflict markers in the text, which the editor never
  shows: `editor/conflicts.ts` draws the two versions, the writer's on the
  accent at half strength and the branch's on the wash, under Keep yours, Keep theirs, and Keep both; Commit refuses while
  one remains), Take theirs, or Keep mine (the next commit replaces theirs).
  On launch, until the writer has opened or saved a draft of their own
  (Open Recent holds something other than the sample, which never joins
  it: `isSample`), `Welcome.tsx` fills the window; Help ▸ Show welcome
  screen brings it back any time: what Stet is in a line, whether `claude`
  and `codex` are installed and signed in (`checkLogin` in
  `packages/ai/src/cli.ts`: `claude auth status` and `codex login status`,
  no model call) with the one command that fixes each, and Try it on a
  sample draft (`lib/sample.ts`: a short post with the problems a first
  read should find and a brief already filled, written once to `sample/`
  in the app's data folder so it keeps its notes like any file), Open a
  draft, or a blank page.
  Sync (`lib/sync.ts`, Settings ▸ Sync, `docs/plan-sync.md`): with a Stet
  Sync server set, a PR file (only those: a local file has no name that
  is the same on every machine) is the same on every machine the writer
  turns sync on: the session, brief, PR record, the recording switch, and
  the working copy's text including uncommitted edits. A file is known by
  `identityOf` (`github.com/owner/repo#number:path`). `flatten` turns the
  state into entities (`note/…`, `pass/…`, `point/<pass>/…`, `order/…`
  for the order a machine last gave a list, `msg/<thread>/<id>`,
  `draft/<n>`, `field/…`, `brief`, `pr`, `record`); messages get an `id`
  and `at` as they join a thread (`stampMessages`, through App's
  `setDiscussions`), so two machines' replies both stay, in time order.
  `show()` opens a PR file's sync before loading it (`startSync`): the
  first time a machine syncs a file it joins what it kept with the
  server's (the server's wins on the same key; text edited on both sides
  merges with `merge3`), and after that the synced copy is the file. While
  it is open the app writes 700 ms after a change (`syncSoon`) and takes in
  other machines' changes in place (`adoptRemote`: `replaceDoc` for the
  text, then the session through `loadSession`, the notes re-anchored),
  writing nothing back until they are in (`adopting`). A synced PR file
  saves itself: the working copy on disk follows each sync write, each
  change that comes in, and the file's opening and closing
  (`writeWorkingCopy`), so it never reads unsaved and leaving it never
  asks; only Commit is manual. A file that does not sync keeps Save, since
  the disk is its only copy. A recording's lines
  also go to the file's log, and Export Session… joins every machine's
  sittings (`mergeRecordings`). Each synced file is listed in one more
  sealed document, the index (`stet:files`, `indexFile`, `listSynced`), so
  Open PR offers "Synced files" (the open one marked "Open now"): picking one on a machine
  that never had it makes the working copy from what sync holds
  (`peekSynced`, `openSynced` in App), the text and PR record included.
  Each row's trash icon removes that file from sync after asking once
  inline (`removeSynced`): its document and recording log are deleted on
  the server and it leaves the index. The server then answers 410 for
  it (`RemovedFromSync`), so every machine stops syncing it, forgets its
  synced copy, and keeps the working copy and session as an ordinary PR
  file with Save back; the footer reads "Not synced · Sync again", which
  revives it (`reviveSynced`) and syncs it as a first machine would.
  The footer shows Synced, Syncing or Not
  synced (with why) beside the branch. Settings ▸ Sync turns it on for the
  first machine (server address and `STET_SYNC_TOKEN`, checked, then a new
  secret), joins with a setup code, copies the code, or turns it off here.
  Platform-specific IO goes through `src/platform/`;
  `src-tauri/` is the Rust shell (file dialogs, store, allowlisted
  process spawning).
- `apps/site` — the website (`@stet/site`): Astro, statically generated,
  styled with Tailwind 4. It is a landing page about the app, not a web
  build of it, and is not packaged into the desktop app. `site.css` copies
  the app's tokens (light, and dark under `prefers-color-scheme`), so a
  token changed in `apps/app/src/app.css` changes here too; the fonts are
  copies of the app's. The components draw the app's own pieces from
  markup (`DockRow`, `ShapeLetter`, `ReviewSplit`, `DraftsCompare`,
  `Wordmark`); `HeroDraft` plays a Shape point being worked (the writer
  types, Stet opens the point, the writer changes the passage, Stet marks
  it done) and shows its final state with reduced motion or without
  JavaScript. Keep its copy true to what the app does now: the reader
  never writes, and the page shows no model wording landing in a draft.
  `src/lib/links.ts` reads the version from `tauri.conf.json`, so a
  release updates the download links; they name the tag because
  pre-releases are skipped by `/releases/latest`. `Dockerfile` (built from
  the repository root) serves `dist` with Caddy (`Caddyfile`) on `$PORT`,
  8080 by default.
- `apps/sync` — Stet Sync's server (`@stet/sync-server`): Node with its
  built-in SQLite and no dependencies, run as TypeScript (`node
  src/main.ts`). A mailbox per document: chunks in arrival order and at
  most one snapshot standing for every chunk up to its `upto`; `GET
  /v1/docs/:id?after&wait` long-polls up to 30 s, `POST` adds a chunk,
  `PUT …/snapshot` folds, `DELETE` removes a document and answers 410
  for it after that (and wakes its long polls) until `POST …/revive`. Every request but `/healthz` needs
  `Authorization: Bearer $STET_SYNC_TOKEN`; CORS is open since the token
  is what admits a machine. `Dockerfile` (built from the root) keeps the
  database in `/data`. The writer deploys it (a VPS, ngrok) behind HTTPS;
  `README.md` is the setup, with Caddy or ngrok and a prompt an agent on the
  server can follow.

## Logs and plans

The feature freeze ended on Nov 25, 2026. The docked letter
(`docs/plan-docked-letter.md`) shipped in v0.4.0; the next build is drafts
and the comparison read (`docs/plan-drafts.md`), for v0.5.0. `docs/wrong-notes.md` logs every
note that was wrong or useless (with why), `docs/feature-requests.md` holds
ideas and candidates to remove, `docs/ux-hiccups.md` holds friction in the
app as it is. Fix bugs and hiccups; build features when Joel asks for them.

## Commands

- `pnpm install`
- `pnpm dev` — browser dev build (fast UI iteration; no model, only the offline checks)
- `pnpm --filter @stet/app desktop` — the Tauri app (needs Rust)
- `pnpm --filter @stet/site dev` / `build` — the website; `docker build -f
  apps/site/Dockerfile -t stet-site .` from the root for its container
- `STET_SYNC_TOKEN=… pnpm --filter @stet/sync-server start` — the sync
  server; `docker build -f apps/sync/Dockerfile -t stet-sync .` from the
  root for its container
- `pnpm test` — vitest across packages
- `pnpm check` — type checks (`astro check` for the site)
- Work lands by pushing straight to main, with no pull request: rebase
  onto `origin/main`, run `pnpm check` and `pnpm test`, then push. If the
  push changed `src-tauri/` and CI's Rust job fails, fix it forward at once.
- CI (`.github/workflows/desktop.yml`) runs the checks
  (`.github/workflows/checks.yml`: `pnpm check`, `pnpm test`, the frontend
  and website builds, and `cargo clippy -D warnings` and `cargo test` on the Rust shell)
  on every push to main that touches code. The three desktop builds run
  only on a `v*` tag or by hand from the Actions tab; they cost about an
  hour of credit per run.
- Release: run the Release workflow (`.github/workflows/release.yml`) from
  the Actions tab on main with a version such as `0.3.0`. It runs the
  checks on that commit first and tags nothing if they fail. It sets the version in
  `tauri.conf.json`, `Cargo.toml` and `Cargo.lock`, commits it to main,
  tags `v0.3.0`, creates the draft release, and starts the desktop builds
  on that tag; every build's installers land on that one draft (created
  first so the jobs do not each make their own) to publish by hand.
  Joel writes every release's notes himself. Once the draft exists, an
  agent sets its body (`gh release edit vX.Y.Z --notes-file`, never the
  title) to the template below, with one bullet per change a writer would
  notice since the last tag, under New or Changed (drop a heading with
  none), and fills in only each bullet's bold lead, a few plain words
  ending in a period. The opening line and the text after each bold lead
  stay TK for Joel, and the Install section stays as it is:

  ```markdown
  TK

  ## New

  - **TK.** TK

  ## Changed

  - **TK.** TK

  ## Install

  The macOS app is signed. On Windows, if SmartScreen stops the installer, click **More info**, then **Run anyway**.

  Then install and log into [Claude Code](https://code.claude.com/docs/en/overview) or [Codex](https://developers.openai.com/codex/cli) from a terminal.
  ```
  The builds sign each update bundle with the `TAURI_SIGNING_PRIVATE_KEY`
  secret (and its password); without the secret the builds fail. One
  job after them, `updater-json`, writes the release's `latest.json`
  from those signatures (`.github/scripts/latest-json.mjs`), since builds
  that each merged their own platform in raced and lost one. The macOS build is signed with
  the Developer ID certificate (`APPLE_CERTIFICATE`, base64 of the
  `.p12`, and `APPLE_CERTIFICATE_PASSWORD`) and notarized with an App
  Store Connect API key (`APPLE_API_KEY`, the key ID;
  `APPLE_API_ISSUER`; `APPLE_API_PRIVATE_KEY`, the `.p8` text); without
  the certificate it builds unsigned, and with the certificate but not
  the key the build fails. Never mark a release a
  pre-release: installed copies find updates through `/releases/latest`,
  which skips pre-releases and drafts, so an update reaches them only once
  its draft is published. Losing the updater key strands every installed
  copy on its version.
- Versioning: a feature a writer would notice, or any change to saved
  sessions or briefs (a migration such as saved Flow opening as Shape),
  is a minor release (0.6.0 → 0.7.0); fixes and small polish are a patch
  (0.7.0 → 0.7.1). Release when there is something worth restarting for,
  not on every push: each release puts the Restart bar in front of every
  installed copy and costs about an hour of CI credit. The Release
  workflow tags main as it stands, so keep main releasable at every push:
  land a feature whole, or hidden until it is done, so a patch never
  ships half of one. 1.0 waits until the session format changes only
  with migrations and the Shape/Line steps are settled.
