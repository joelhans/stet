# Writing provenance

Stet can keep a log of how a draft was written, edit by edit, and play it
back. Turn on **Record this session** in Settings ▸ This file before you
start writing; File ▸ Replay Session… plays it back, and File ▸ Export
Session… saves it as one file anyone can replay in Stet (Replay ▸ Open a
session file…) or with their own script.

## What it shows

Replay rebuilds the draft one edit at a time and marks every character by
where it came from:

| Mark | Means |
| --- | --- |
| Plain ink | Typed in Stet (or brought back by undo and redo) |
| Muted ink | In the draft before recording began |
| Wash | Pasted from the writer's own text |
| Caution tint | Pasted, matching nothing in the session |
| Warn tint | Pasted, matching a model's output |
| Dotted underline | Changed outside Stet, by Stet itself (a blank new draft), or with no edit in the log (including text synced from a computer that was not recording) |

Each paste is checked in this order:

1. **Moved within the draft**: the pasted text is in the draft as it stood,
   in an earlier draft, or in text deleted earlier, or the writer copied it
   from the draft in Stet just before. Models quote the draft back all the
   time, so the writer's own text wins over a model match.
2. **Matches model text**: the whole paste, or a run of eight or more of
   its words, is in what a model returned earlier in the session (every
   read, reply, score, plan and lookup; a lookup's output includes what it
   read). Quotes, dashes and whitespace are compared loosely.
3. **Matches nothing in the session**: neither. It came from outside Stet.

The summary gives the share of the final draft each mark covers, and the
list beside the draft shows every paste, including ones later deleted.

## What it can't show

- **It is evidence, not proof.** Stet writes the log on the writer's own
  computer. Someone who changes the app or edits the file can fake it.
- **It covers only Stet.** Text written in another app shows as a paste
  from outside; words read elsewhere and typed out by hand look like typing.
- **It starts when recording starts.** Text already in the draft is marked
  as such, and nothing says where it came from.
- **A match is not a source.** A paste that matches a model's output was
  pasted by the writer; Stet never puts a model's words into the draft. A
  short paste can match by chance.

## The hash chain

Every line carries `h`, the SHA-256 of the `h` before it, a newline, and
the line as written without `h`. The first chained line hashes on from the
last line's `h`, or from the SHA-256 of the whole file before it when that
line has none (a recording from before the chain), or from `''` in an
empty file. Replay checks every link and reports the first line that does
not follow.

A file kept in Stet Sync is recorded on each computer that opens it, and
each computer keeps its own chain. The exported recording joins them
sitting by sitting, so replay follows each chain on its own: a line must
follow the latest line of one of them, and a header may begin a new one.
Each computer's chain ends in its own latest hash; publish each.

## Writing on more than one computer

Each computer's sitting keeps its own copy of the draft, and replay plays
the sittings together in time. When Stet Sync brings another computer's
text in (a `sync` edit), replay looks for that exact text among what the
other sittings' logs have rebuilt, and the synced characters keep the marks
they have there: words typed on the Mac and synced to the laptop still read
as typed. A sitting that opens on text another sitting has does the same.
The match is on the text itself, so it holds when the computers' clocks
disagree: a synced edit waits, up to ten minutes of the other sittings'
time, for another sitting to reach its text.

Synced text that no log produced, such as text from a computer that was not
recording, is marked as changed with no edit in the log. Both windows can
stay open, and you can type on either; the only gap is a computer that
does not record.

## The format

One JSON object per line, each with `type` and `at` (ISO time). Format 3
(`RECORDING_FORMAT` in `apps/app/src/lib/recorder.ts`):

- `header`: a new sitting. `format`, `run`, `file`, `app`, `provider`, `model`.
- `draft`: the draft as it is now, numbered `draft`. `text` holds it whole
  (the first time, or another draft); `splice` (`from`, `to`, `insert`) is
  a change no edit explains; neither means the edits already brought it
  here. Calls name it by `id` in `draftAt`.
- `edits`: `t` (epoch ms) and `k`, a list of `[ms after t, userEvent,
  changes]`, where `changes` is `[[from, to, insert], …]` in the draft's
  coordinates before that edit. The events are CodeMirror's
  (`input.type`, `input.paste`, `input.drop`, `delete.backward`,
  `delete.cut`, `move.drop`, `undo`, `redo`…), plus `disk` for the file
  changing outside Stet, `sync` (format 3) for Stet Sync bringing in
  another computer's text, and `other` for an edit with none.
- `copy`: `from` (`draft`, `earlier`, `stet`) and the copied `text`.
- `call`: a model call or lookup, with its `request` and raw `response`.
- `writer`, `stet`: what the writer and Stet did.
- `session` (exports only, last line, outside the chain): the session and
  brief as they stood.

Format 1 recordings have no `edits`, `copy` or `h`; replay shows their
drafts as the model read them and says it cannot tell typing from pasting.

A long essay with many revisions (about 100,000 edits on a 94,000
character draft) makes a log of about 4 MB that replays in under a second.
