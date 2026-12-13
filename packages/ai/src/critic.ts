import {
  briefHas,
  MAX_BRIEF_ASKS,
  findQuote,
  mergeStreams,
  offersWording,
  rejectRewrites,
  splitSections,
  type CancelSignal,
  type Critic,
  type Draft,
  type Impression,
  type Reading,
  type Section,
  atDepth,
  overTarget,
  wordCount,
} from '@stet/core'
import type { JsonSchema, ModelClient } from './client.js'
import { draftsSchema, impressionSchema, parseDrafts, parseImpression } from './schemas.js'
import { SECTION_INSTRUCTIONS, SHAPE_INSTRUCTIONS, briefToText, criticInput, criticInstructions, sectionInput, shapeInput } from './prompts.js'

/** Model calls in flight at once. Each CLI call is a process. */
const CONCURRENCY = 4
/** Remembered reads. Each pause while typing at Line adds one. */
const CACHE_SIZE = 200

/**
 * The model critic. Output is constrained three times over: a JSON schema the
 * provider enforces, parseDrafts / parseImpression dropping anything
 * off-shape, and quotes the writer never wrote being dropped (rejectRewrites
 * for notes; for points, the passage alone goes and the point stays).
 *
 * At Shape the reader reads the whole piece once, as an editor's first pass,
 * and returns the critique letter (to `onImpression`) with its points in the
 * order to work them. It raises no notes. The writer's `focus` for the pass
 * and the points every pass has raised so far go in the prompt.
 *
 * At Line a draft with headings is read a section at a time, in parallel,
 * so notes arrive as each section is done. Each section read gets the whole
 * draft with that section marked, so a note on one part can see the rest;
 * the shared draft is one prompt prefix, which providers cache. Sections the
 * writer has not touched since the last read are not sent again, so a pause
 * while typing costs one call. Any note of another step's kind is dropped.
 *
 * `fresh` forgets everything remembered and reads again, with the earlier
 * notes and points in mind.
 *
 * `onReading` hears which stretches are at the model right now: a call
 * counts from when it is sent (not while it waits for a slot) until its
 * answer is in. Remembered reads are never reported.
 */
export function aiCritic(client: ModelClient): Critic {
  const remembered = new Map<string, Draft[]>()
  const letters = new Map<string, Impression | null>()
  const remember = <T>(cache: Map<string, T>, key: string, value: T) => {
    cache.set(key, value)
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  }

  async function ask(instructions: string, content: string, signal?: CancelSignal, schema: JsonSchema = draftsSchema): Promise<unknown> {
    return client.generateJson({
      instructions,
      input: [{ role: 'user', content }],
      schema,
      signal: signal as AbortSignal | undefined,
    })
  }

  return {
    name: 'ai',
    async *critique({ doc, brief, prior, points = [], fresh, depth = 'line', guide, focus, target, readingFor, onImpression, onReading }, signal) {
      if (doc.trim() === '') return
      if (fresh) {
        remembered.clear()
        letters.clear()
      }
      const wholePiece: Reading = { from: 0, to: doc.length, heading: null, whole: true }

      // What is at the model right now, reported as it changes.
      const inFlight = new Set<Reading>()
      const reading = async <T>(what: Reading, call: () => Promise<T>): Promise<T> => {
        inFlight.add(what)
        onReading?.([...inFlight])
        try {
          return await call()
        } finally {
          inFlight.delete(what)
          onReading?.([...inFlight])
        }
      }

      try {
        if (depth === 'shape') {
          const asked = focus?.trim() ?? ''
          const key = [JSON.stringify(brief), guide ?? '', asked, target ?? '', doc].join('\u0000')
          let impression = letters.get(key)
          if (impression === undefined) {
            const answer = await reading(wholePiece, () => ask(SHAPE_INSTRUCTIONS, shapeInput(doc, brief, points, guide, asked, target), signal, impressionSchema))
            impression = parseImpression(answer, depth)
            if (impression) {
              // A label names what the writer asked for; a pass that asked for nothing keeps its own name.
              if (!asked) delete impression.label
              // A passage the writer never wrote is not a place to work; the point stands without it.
              impression.points = impression.points.map((p) => ({ ...p, quotes: p.quotes.filter((q) => q.trim() && findQuote(doc, q) !== null) }))
              // A question about the brief never suggests an answer, and asks again about a part the writer answered only where it quotes the draft disagreeing.
              const said = `${doc}\n${briefToText(brief)}`
              const asks = impression.points
                .filter((p) => p.brief && !offersWording(said, p.text) && !(brief && briefHas(brief, p.brief) && p.quotes.length === 0))
                .slice(0, MAX_BRIEF_ASKS)
              impression.points = [...asks, ...impression.points.filter((p) => !p.brief)]
              // A draft still over the length it was asked for is not a 5, whatever the reader felt.
              if (target !== undefined && overTarget(wordCount(doc), target) && impression.score > 4) impression.score = 4
            }
            remember(letters, key, impression)
          }
          if (impression) onImpression?.(impression)
          return
        }

        const briefKey = `${depth}\u0000${JSON.stringify(brief)}\u0000${readingFor ?? ''}\u0000${guide ?? ''}`
        const parse = (answer: unknown) => parseDrafts(answer).filter((d) => atDepth(d.kind, depth))
        // The reader only hears about notes at this depth: those are the ones it must not raise again.
        prior = prior.filter((n) => atDepth(n.kind, depth))
        const sections = splitSections(doc)
        const instructions = criticInstructions(sections.length > 1 ? SECTION_INSTRUCTIONS : '')

        // A short piece is one read.
        if (sections.length <= 1) {
          const key = `${briefKey}\u0000${doc}`
          const hit = remembered.get(key)
          if (hit) {
            yield hit
            return
          }
          const drafts = rejectRewrites(doc, parse(await reading(wholePiece, () => ask(instructions, criticInput(doc, brief, prior, guide, readingFor), signal))))
          remember(remembered, key, drafts)
          yield drafts
          return
        }

        const run = limit(CONCURRENCY)
        const reads: Promise<Draft[]>[] = sections.map((section) => {
          const key = `${briefKey}\u0000${section.text}`
          const hit = remembered.get(key)
          if (hit) return Promise.resolve(hit)
          return run(async () => {
            const what: Reading = { from: section.from, to: section.to, heading: section.heading, whole: false }
            const drafts = rejectRewrites(section.text, parse(await reading(what, () => readSection(section))))
            remember(remembered, key, drafts)
            return drafts
          })
        })
        yield* mergeStreams(reads.map(once))

        function readSection(section: Section): Promise<unknown> {
          const local = prior.filter((n) => n.quote !== '' && findQuote(section.text, n.quote) !== null)
          return ask(instructions, sectionInput(doc, section, brief, local, guide, readingFor), signal)
        }
      } finally {
        // Cancelled mid-read: the calls still finish on their own, but nobody is listening.
        if (inFlight.size) {
          inFlight.clear()
          onReading?.([])
        }
      }
    },
  }
}

async function* once<T>(p: Promise<T>): AsyncGenerator<T> {
  yield await p
}

/** Run at most `n` tasks at a time; the rest wait their turn. */
function limit(n: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0
  const queue: (() => void)[] = []
  const next = () => {
    active--
    queue.shift()?.()
  }
  return (task) =>
    new Promise((resolve, reject) => {
      const start = () => {
        active++
        task().then(resolve, reject).finally(next)
      }
      if (active < n) start()
      else queue.push(start)
    })
}
