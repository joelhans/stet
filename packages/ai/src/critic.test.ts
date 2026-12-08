import { describe, expect, it } from 'vitest'
import { allDrafts, type Impression, type PriorNote, type Reading } from '@stet/core'
import type { GenerateJsonRequest, ModelClient } from './client.js'
import { aiCritic } from './critic.js'
import { SECTION_BEGINS, SECTION_ENDS } from './prompts.js'

const para = (n: number, word: string) => Array.from({ length: n }, (_, i) => `${word}${i}`).join(' ') + '.'
const DOC = `## One\n\n${para(90, 'a')}\n\n## Two\n\n${para(90, 'b')}\n\n## Three\n\n${para(90, 'c')}\n`

/** The marked section of a section-read prompt, or null for a whole read. */
const markedSection = (content: string): string | null => {
  const begin = content.indexOf(SECTION_BEGINS)
  if (begin === -1) return null
  return content.slice(begin + SECTION_BEGINS.length, content.indexOf(SECTION_ENDS))
}

/** Answers a section read with a note quoting its first word, a whole read with a whole-piece note, and records the calls. */
function fakeClient(kind = 'clarity') {
  const calls: GenerateJsonRequest[] = []
  const client: ModelClient = {
    async generateJson(req) {
      calls.push(req)
      const section = markedSection(req.input[0]!.content)
      const quote = section ? (section.replace(/^#.*\n/m, '').trim().split(/\s+/)[0] ?? '') : ''
      return { notes: [{ kind, severity: 'low', quote, body: `About ${quote || 'the whole piece'}.` }] }
    },
  }
  return { client, calls }
}

describe('aiCritic', () => {
  it('reads the whole piece once at Shape, for the letter and its points, and raises no notes', async () => {
    const calls: GenerateJsonRequest[] = []
    const client: ModelClient = {
      async generateJson(req) {
        calls.push(req)
        return {
          score: 3,
          summary: 'Earnest but centered on the author.',
          works: ['The opening question.'],
          points: [
            { text: "Open on the reader's problem.", quotes: ['b0 b1', 'not in the draft', ''] },
            { text: 'Decide who this is for.', quotes: [] },
          ],
          label: 'Ignored',
        }
      },
    }
    const seen: Impression[] = []
    const drafts = await allDrafts(aiCritic(client), { doc: DOC, brief: null, prior: [], depth: 'shape', onImpression: (i) => seen.push(i) })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.schema.name).toBe('impression')
    expect(calls[0]!.instructions).toContain('score out of five')
    expect(markedSection(calls[0]!.input[0]!.content)).toBeNull()
    expect(drafts).toEqual([])
    // A passage the writer never wrote is dropped; the point stays. The editorial read keeps no label.
    expect(seen).toEqual([
      {
        depth: 'shape',
        score: 3,
        summary: 'Earnest but centered on the author.',
        works: ['The opening question.'],
        points: [
          { text: "Open on the reader's problem.", quotes: ['b0 b1'] },
          { text: 'Decide who this is for.', quotes: [] },
        ],
      },
    ])
  })

  it('does not read Shape again for the same draft, and tells the reader which points are raised', async () => {
    const calls: GenerateJsonRequest[] = []
    const client: ModelClient = {
      generateJson: async (req) => (calls.push(req), { score: 3, summary: 'Fine.', works: [], points: [], label: '' }),
    }
    const critic = aiCritic(client)
    const seen: Impression[] = []
    const points = [
      { text: 'Cut the history.', status: 'done' as const },
      { text: 'Name the reader.', status: 'open' as const },
    ]
    await allDrafts(critic, { doc: DOC, brief: null, prior: [], points, depth: 'shape', onImpression: (i) => seen.push(i) })
    expect(calls[0]!.input[0]!.content).toContain('## Points already raised\n- [done] Cut the history.\n- [open] Name the reader.')
    await allDrafts(critic, { doc: DOC, brief: null, prior: [], points, depth: 'shape', onImpression: (i) => seen.push(i) })
    expect(calls).toHaveLength(1)
    // The remembered letter is handed over again.
    expect(seen).toHaveLength(2)
    await allDrafts(critic, { doc: DOC.replace('b1 ', 'b1 changed '), brief: null, prior: [], points, depth: 'shape' })
    expect(calls).toHaveLength(2)
  })

  it('reads only the sections at Line, with no impression', async () => {
    const { client, calls } = fakeClient()
    const seen: Impression[] = []
    const drafts = await allDrafts(aiCritic(client), { doc: DOC, brief: null, prior: [], onImpression: (i) => seen.push(i) })
    expect(calls).toHaveLength(3)
    for (const c of calls) {
      expect(c.instructions).toContain('one section')
      expect(c.instructions).toContain('at most 3 clarity notes and 3 copy notes')
      expect(c.schema.name).toBe('notes')
    }
    expect(seen).toEqual([])
    expect(drafts.map((d) => d.quote).sort()).toEqual(['a0', 'b0', 'c0'])
  })

  it('leads with questions about the brief only where the draft leaves it open', async () => {
    const client: ModelClient = {
      generateJson: async () => ({
        score: 3,
        summary: 'Two pieces in one.',
        works: [],
        readingFor: ' Developers choosing a tunnel. ',
        unclear: [
          // The writer answered the audience and nothing in the draft disagrees: not asked again.
          { field: 'audience', question: 'Who is this for?', quotes: [] },
          // The answered purpose, with the draft quoted disagreeing: asked.
          { field: 'purpose', question: 'The brief says trust, but this section sells features. Which is it?', quotes: ['b0 b1'] },
          // A second question about the same part: dropped.
          { field: 'purpose', question: 'Why does this exist?', quotes: [] },
          // A suggested answer is wording the writer never wrote: dropped.
          { field: 'promise', question: 'Should they leave "knowing exactly which controls stop abuse on ngrok"?', quotes: [] },
          { field: 'flow', question: 'Is the incident the hook or the history?', quotes: ['not in the draft'] },
        ],
        points: [{ text: 'Open on the incident.', quotes: [] }],
        label: '',
      }),
    }
    const brief = { purpose: 'Readers trust us more.', audience: 'Developers.', promise: '', flow: [], updatedAt: '' }
    let impression: Impression | null = null
    await allDrafts(aiCritic(client), { doc: DOC, brief, prior: [], depth: 'shape', onImpression: (i) => (impression = i) })
    expect(impression!.readingFor).toBe('Developers choosing a tunnel.')
    expect(impression!.points).toEqual([
      { text: 'The brief says trust, but this section sells features. Which is it?', quotes: ['b0 b1'], brief: 'purpose' },
      // An open part may be asked about without a passage; one the draft does not have is dropped, the question kept.
      { text: 'Is the incident the hook or the history?', quotes: [], brief: 'flow' },
      { text: 'Open on the incident.', quotes: [] },
    ])
  })

  it('gives each section read the whole draft with that section marked', async () => {
    const { client, calls } = fakeClient()
    await allDrafts(aiCritic(client), { doc: DOC, brief: null, prior: [] })
    const two = calls.find((c) => markedSection(c.input[0]!.content)?.includes('## Two'))!
    const content = two.input[0]!.content
    // The marked part is exactly section Two; the rest of the draft is there in full, in order, outside the markers.
    expect(markedSection(content)!.trim()).toBe(`## Two\n\n${para(90, 'b')}`)
    expect(content.indexOf('a89.')).toBeLessThan(content.indexOf(SECTION_BEGINS))
    expect(content.indexOf(SECTION_ENDS)).toBeLessThan(content.indexOf('## Three'))
    expect(content).toContain('c89.')
    expect(content.split('## Two')).toHaveLength(2)
  })

  it('does not read a section again when only another one changed', async () => {
    const { client, calls } = fakeClient()
    const critic = aiCritic(client)
    await allDrafts(critic, { doc: DOC, brief: null, prior: [] })
    calls.length = 0
    const edited = DOC.replace('b1 ', 'b1 changed ')
    const drafts = await allDrafts(critic, { doc: edited, brief: null, prior: [] })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.input[0]!.content).toContain('b1 changed')
    // Remembered notes for the untouched sections still come back.
    expect(drafts.map((d) => d.quote).sort()).toEqual(['a0', 'b0', 'c0'])
  })

  it('says which stretches are at the model, and not the remembered ones', async () => {
    const { client, calls } = fakeClient()
    const critic = aiCritic(client)
    const seen: Reading[][] = []
    await allDrafts(critic, { doc: DOC, brief: null, prior: [], onReading: (r) => seen.push(r) })
    // Every section was in flight at some point, with the right spans; nothing is left at the end.
    const peak = seen.reduce((a, b) => (b.length > a.length ? b : a), [])
    expect(peak.map((r) => r.heading).sort()).toEqual(['## One', '## Three', '## Two'])
    const two = peak.find((r) => r.heading === '## Two')!
    expect(DOC.slice(two.from, two.to).trim()).toBe(`## Two\n\n${para(90, 'b')}`)
    expect(seen[seen.length - 1]).toEqual([])

    calls.length = 0
    seen.length = 0
    await allDrafts(critic, { doc: DOC.replace('b1 ', 'b1 changed '), brief: null, prior: [], onReading: (r) => seen.push(r) })
    expect(seen.flat().map((r) => r.heading)).toEqual(['## Two'])
  })

  it('reads everything again when asked to, with the earlier notes in the prompt', async () => {
    const { client, calls } = fakeClient()
    const critic = aiCritic(client)
    await allDrafts(critic, { doc: DOC, brief: null, prior: [] })
    calls.length = 0
    const prior: PriorNote[] = [
      { kind: 'clarity', severity: 'low', quote: 'b0', body: 'Who knows b0?', status: 'open', replies: [{ role: 'writer', text: 'It is the second thing.' }] },
      { kind: 'copy', severity: 'low', quote: 'c0', body: 'Spelled two ways.', status: 'dismissed', replies: [] },
      { kind: 'purpose', severity: 'medium', quote: '', body: 'Why does this exist?', status: 'dismissed', replies: [] },
    ]
    await allDrafts(critic, { doc: DOC, brief: null, prior, fresh: true })
    expect(calls).toHaveLength(3)
    const two = calls.find((c) => markedSection(c.input[0]!.content)?.includes('## Two'))!
    expect(two.input[0]!.content).toContain('[open] (clarity) "b0" — Who knows b0?')
    expect(two.input[0]!.content).toContain('Writer: It is the second thing.')
    // A section read hears only the notes on its own section.
    expect(two.input[0]!.content).not.toContain('Spelled two ways.')
    // A note of another depth is neither shown nor raised at this one, so the reader does not hear about it.
    for (const c of calls) expect(c.input[0]!.content).not.toContain('Why does this exist?')
  })

  it('reads a short piece in one call', async () => {
    const { client, calls } = fakeClient()
    await allDrafts(aiCritic(client), { doc: 'Just a short note to the team.', brief: null, prior: [] })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.instructions).not.toContain('one section')
  })

  it('labels a Shape pass the writer asked for, and only that', async () => {
    const answer = { score: 4, summary: 'Honest.', works: [], points: [], label: '  Honesty and bookmarks ' }
    const client: ModelClient = { generateJson: async () => answer }
    const read = async (focus: string) => {
      let impression: Impression | null = null
      await allDrafts(aiCritic(client), { doc: 'Just a short note to the team.', brief: null, prior: [], depth: 'shape', focus, onImpression: (i) => (impression = i) })
      return impression as Impression | null
    }
    expect((await read('Is this honest, and would a developer bookmark it?'))?.label).toBe('Honesty and bookmarks')
    // The editorial read asked for nothing; a label the model offers anyway is not kept.
    expect(await read('')).not.toHaveProperty('label')
  })

  it('drops notes of another step at Line', async () => {
    const { client, calls } = fakeClient('purpose')
    const drafts = await allDrafts(aiCritic(client), { doc: DOC, brief: null, prior: [] })
    expect(calls).toHaveLength(3)
    for (const c of calls) expect(c.instructions).toContain("Every note's kind is one of: clarity, copy.")
    expect(drafts).toEqual([])
  })

  it('puts the house guide in every prompt and reads again when it changes', async () => {
    const { client, calls } = fakeClient()
    const critic = aiCritic(client)
    await allDrafts(critic, { doc: DOC, brief: null, prior: [], guide: 'Lead with the reader.' })
    for (const c of calls) expect(c.input[0]!.content).toContain('## House guide\nLead with the reader.')
    calls.length = 0
    await allDrafts(critic, { doc: DOC, brief: null, prior: [], guide: 'Lead with the reader.' })
    expect(calls).toHaveLength(0)
    await allDrafts(critic, { doc: DOC, brief: null, prior: [], guide: 'Lead with the writer.' })
    expect(calls).toHaveLength(3)
  })

  it("holds a Shape pass to the writer's focus, and reads again when it changes", async () => {
    const { client, calls } = fakeClient()
    const critic = aiCritic(client)
    const ask = (focus: string) => allDrafts(critic, { doc: DOC, brief: null, prior: [], depth: 'shape', focus })
    await ask('Only claims that need checking.')
    expect(calls).toHaveLength(1)
    for (const c of calls) expect(c.input[0]!.content).toContain('## What the writer asked for in this pass\nOnly claims that need checking.\nHold to this.')
    calls.length = 0
    await ask('Only claims that need checking.')
    expect(calls).toHaveLength(0)
    await ask('Three structural concerns.')
    expect(calls).toHaveLength(1)
  })

  it('leaves the focus out of a Line read', async () => {
    const { client, calls } = fakeClient()
    await allDrafts(aiCritic(client), { doc: DOC, brief: null, prior: [], focus: 'Only claims that need checking.' })
    for (const c of calls) expect(c.input[0]!.content).not.toContain('What the writer asked for')
  })
})
