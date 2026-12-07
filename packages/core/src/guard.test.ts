import { describe, expect, it } from 'vitest'
import { offersWording, rejectRewrites } from './guard.js'
import type { Draft } from './note.js'

const doc = 'Most drops are the agent, not the tunnel. When the agent cannot reach the edge it tears the session down.'
const draft = (body: string): Draft => ({ kind: 'clarity', severity: 'low', quote: 'Most drops', body })

describe('rejectRewrites', () => {
  it('keeps notes that quote the writer', () => {
    const kept = rejectRewrites(doc, [draft('You say "the agent, not the tunnel" but never define either.')])
    expect(kept).toHaveLength(1)
  })

  it('keeps short quoted phrases that are not in the document', () => {
    expect(rejectRewrites(doc, [draft('Is "edge" the right word here?')])).toHaveLength(1)
  })

  it('does not read the apostrophes of contractions as a quote', () => {
    expect(rejectRewrites(doc, [draft("I didn't look there, and in this session I can't search that repository.")])).toHaveLength(1)
    expect(rejectRewrites(doc, [draft("Consider: 'Tunnels usually drop because the agent loses its connection.'")])).toHaveLength(0)
  })

  it('keeps quotes of the writer retyped the way a model retypes them', () => {
    const md = 'Antivirus tools don’t inspect the payload—they guess. See the [card rule](https://x.dev) for **every single connection** today.'
    for (const body of [
      `"Antivirus tools don't inspect the payload" opens well.`,
      `"inspect the payload - they guess" lands.`,
      `"See the card rule for every single connection" is clear.`,
      `"Antivirus tools don’t inspect … they guess" holds.`,
      `"Every single connection today." needs a source.`,
    ])
      expect(offersWording(md, body), body).toBe(false)
    // An ellipsis does not launder new words.
    expect(offersWording(md, `"Antivirus tools don’t inspect … the packets they were never built to read"`)).toBe(true)
  })

  it('drops notes that propose six or more words the writer did not write', () => {
    const smuggled = draft('Consider: "Tunnels usually drop because the agent loses its connection."')
    expect(rejectRewrites(doc, [smuggled])).toHaveLength(0)
  })

  it('drops rewrites in curly or single quotes too', () => {
    expect(rejectRewrites(doc, [draft('Try “The agent, not the tunnel, is what drops.”')])).toHaveLength(0)
    expect(rejectRewrites(doc, [draft("Try 'The agent, not the tunnel, is what drops.'")])).toHaveLength(0)
  })
})
