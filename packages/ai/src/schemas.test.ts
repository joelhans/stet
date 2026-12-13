import { READERS } from '@stet/core'
import { describe, expect, it } from 'vitest'
import { compareSchema } from './compare.js'
import { rescoreSchema } from './point.js'
import { draftsSchema, impressionSchema, parseDrafts, parseImpression } from './schemas.js'
import { planSchema } from './talk.js'

describe('reader attribution', () => {
  it('requires a known reader as the last field of each new AI observation', () => {
    const item = (...fields: string[]) => ({ items: { required: [...fields, 'reader'], properties: { reader: { type: 'string', enum: READERS } } } })
    const points = item('text', 'quotes')
    expect(draftsSchema.schema.properties).toMatchObject({ notes: item('kind', 'severity', 'quote', 'body') })
    expect(impressionSchema.schema.properties).toMatchObject({ unclear: item('field', 'question', 'quotes'), points })
    expect(planSchema.schema.properties).toMatchObject({ passes: { items: { properties: { points } } } })
    expect(compareSchema.schema.properties).toMatchObject({ points: item('text', 'quotes', 'was') })
    expect(rescoreSchema.schema).toMatchObject({ required: ['score', 'summary', 'held', 'heldReader'], properties: { heldReader: { enum: [...READERS, ''] } } })
  })

  it('keeps brief and editorial points in order and drops unknown names, not feedback', () => {
    const letter = parseImpression({
      score: 3, summary: 'The evidence is thin.',
      unclear: [{ field: 'audience', question: 'Who needs this?', reader: 'Lou' }],
      points: [{ text: 'Show the data.', reader: 'Moss' }, { text: 'Consider alternatives.', reader: 'Other' }],
    }, 'shape')
    expect(letter?.points.map((p) => [p.text, p.reader])).toEqual([
      ['Who needs this?', 'Lou'], ['Show the data.', 'Moss'], ['Consider alternatives.', undefined],
    ])
    const note = { kind: 'clarity', severity: 'low', quote: 'it', body: 'What does this refer to?' }
    expect(parseDrafts({ notes: [{ ...note, reader: 'Pip' }, note, { ...note, reader: 'Other' }] }).map((n) => n.reader)).toEqual(['Pip', undefined, undefined])
  })
})
