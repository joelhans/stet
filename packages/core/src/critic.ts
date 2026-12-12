import type { Brief } from './brief.js'
import type { Draft, NoteStatus, Range } from './note.js'
import type { Depth, Impression } from './depth.js'

/** A note from an earlier read and what the writer said about it, so a critic does not repeat itself. */
export interface PriorNote extends Draft {
  status: NoteStatus
  /** The login of the person who left it on the pull request, when it is not the reader's own. */
  by?: string
  replies: { role: 'writer' | 'reader'; text: string }[]
}

export interface CriticInput {
  doc: string
  brief: Brief | null
  /** Earlier notes on this draft. Empty on a first read. */
  prior: PriorNote[]
  /** At Shape, the points every pass on this draft has raised so far, so a new letter does not repeat them. */
  points?: { text: string; status: 'open' | 'done' }[]
  /** Read everything again, ignoring anything remembered from an earlier read. */
  fresh?: boolean
  /** Which step to read at. Defaults to 'line'. */
  depth?: Depth
  /** At Line, who the last Shape letter took the piece to be for (`Impression.readingFor`), for the parts the brief leaves open. */
  readingFor?: string
  /** What the writer asked this Shape pass for, in their words. Empty: the default editorial lenses. */
  focus?: string
  /** The word count the writer asked this Shape pass to reach (`lengthGoal`), so the reader cuts toward a number it is told rather than one it guesses. */
  target?: number
  /** House guidance the reader judges by, such as a style guide or a brand-feel rubric. */
  guide?: string
  /** Hears the reader's overall impression from a shape read. */
  onImpression?: (impression: Impression) => void
  /** Told, whenever it changes, which stretches of the draft a model is reading right now. Empty when none is. */
  onReading?: (reading: Reading[]) => void
}

/** A stretch of the draft a model call is reading. `whole` is the pass over the entire piece for shape. */
export interface Reading extends Range {
  heading: string | null
  whole: boolean
}

/** Structural subset of AbortSignal, so core needs no DOM or Node lib. */
export interface CancelSignal {
  readonly aborted: boolean
  addEventListener(type: 'abort', listener: () => void): void
}

/**
 * Anything that reads a draft and returns observations. Implementations:
 * the heuristic critic below (offline), and an AI critic whose model output
 * is validated against the Draft shape before it gets here.
 *
 * Drafts come in batches as they are ready, so a slow reader's notes on one
 * section can show while it is still on the next. A critic that has nothing
 * to say yields nothing; it may also yield an empty batch.
 */
export interface Critic {
  readonly name: string
  critique(input: CriticInput, signal?: CancelSignal): AsyncIterable<Draft[]>
}

/** Every draft a critic has, once it is done. For tests and one-shot callers. */
export async function allDrafts(critic: Critic, input: CriticInput, signal?: CancelSignal): Promise<Draft[]> {
  const out: Draft[] = []
  for await (const batch of critic.critique(input, signal)) out.push(...batch)
  return out
}

/** Run several critics at once and pass their batches on in the order they arrive. One failing critic fails the run. */
export function composeCritics(critics: Critic[]): Critic {
  return {
    name: critics.map((c) => c.name).join('+'),
    critique(input, signal) {
      return mergeStreams(critics.map((c) => c.critique(input, signal)))
    },
  }
}

/** Interleave several async iterables, yielding each item as soon as its source has it. */
export async function* mergeStreams<T>(sources: AsyncIterable<T>[]): AsyncGenerator<T> {
  const iterators = sources.map((s) => s[Symbol.asyncIterator]())
  type Step = { i: number; result: IteratorResult<T> }
  const pending = new Map<number, Promise<Step>>()
  const pull = (i: number) => pending.set(i, iterators[i]!.next().then((result) => ({ i, result })))
  iterators.forEach((_, i) => pull(i))
  try {
    while (pending.size > 0) {
      const { i, result } = await Promise.race(pending.values())
      if (result.done) pending.delete(i)
      else {
        pull(i)
        yield result.value
      }
    }
  } finally {
    await Promise.all(iterators.map((it) => it.return?.()))
  }
}

const LONG_SENTENCE_WORDS = 35
const LONG_PARAGRAPH_WORDS = 150

function wordCount(s: string): number {
  return s.split(/\s+/).filter(Boolean).length
}

/**
 * Offline critic with a few mechanical checks. Exists so the whole pipeline
 * (critique → anchor → decorate → toggle) works without an API key, and as a
 * floor the AI critic should clear.
 */
export const heuristicCritic: Critic = {
  name: 'heuristic',
  async *critique({ doc, depth = 'line' }: CriticInput): AsyncGenerator<Draft[]> {
    // Shape raises points, not notes, and Brief reads nothing; the pill already flags a missing brief.
    if (depth !== 'line') return
    const drafts: Draft[] = []

    // Word counts: a long paragraph or a long sentence is where the reader runs out of breath.
    const paragraphs = doc.split(/\n\s*\n/)
    for (const para of paragraphs) {
      const trimmed = para.trim()
      if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('```')) continue
      // A paragraph that opens with whitespace is indented code or markup
      // that proseOf masked (a component, a table of props); its word count
      // says nothing about the prose.
      if (/^[ \t]/.test(para)) continue

      if (wordCount(trimmed) > LONG_PARAGRAPH_WORDS) {
        drafts.push({
          kind: 'clarity',
          severity: 'low',
          quote: firstWords(trimmed, 8),
          body: `This paragraph runs ${wordCount(trimmed)} words. Is it carrying more than one idea?`,
          mechanical: true,
        })
      }

      for (const sentence of trimmed.match(/[^.!?]+[.!?]+(\s|$)/g) ?? []) {
        const n = wordCount(sentence)
        if (n > LONG_SENTENCE_WORDS) {
          drafts.push({
            kind: 'clarity',
            severity: 'low',
            quote: sentence.trim(),
            body: `${n} words in one sentence. Where does the reader get to breathe?`,
            mechanical: true,
          })
        }
      }
    }

    yield drafts
  },
}

function firstWords(s: string, n: number): string {
  return s.split(/\s+/).slice(0, n).join(' ')
}
