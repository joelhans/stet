import { describe, expect, it } from 'vitest'
import { proseOf } from './prose.js'
import { findQuote } from './anchor.js'
import { allDrafts, heuristicCritic } from './critic.js'
import { emptyBrief } from './brief.js'

const MDX = `---
author: "Joel"
title: "Why tunnels drop"
---
import { Callout } from '@/components'

You set up a tunnel.

\`\`\`js
import fs from 'node:fs'
\`\`\`

export const meta = { x: 1 }
The end.
`

describe('proseOf', () => {
  it('blanks frontmatter and MDX module lines but keeps every offset', () => {
    const prose = proseOf(MDX)
    expect(prose.length).toBe(MDX.length)
    expect(prose).not.toContain('author')
    expect(prose).not.toContain('Callout')
    expect(prose).not.toContain('meta')
    expect(prose).toContain('You set up a tunnel.')
    expect(prose).toContain('The end.')
    // Import inside a code fence is code the reader sees; it stays.
    expect(prose).toContain("import fs from 'node:fs'")
  })

  it('quotes from the prose anchor at the same place in the full document', () => {
    const prose = proseOf(MDX)
    const inProse = findQuote(prose, 'You set up a tunnel.')
    const inDoc = findQuote(MDX, 'You set up a tunnel.')
    expect(inProse).toEqual(inDoc)
  })

  it('leaves a document without frontmatter alone', () => {
    const doc = '# Title\n\nA horizontal rule follows.\n\n---\n\nMore.\n'
    expect(proseOf(doc)).toBe(doc)
  })

  it('masks JSX tags and expressions but keeps the text between them', () => {
    const doc = [
      '<Tabs defaultValue="audit">',
      '<Tab value="audit">Audit my account</Tab>',
      '<Prompt',
      '  calls={3}',
      '>Audit my cloud account. What is out of date?</Prompt>',
      '</Tabs>',
      '',
      'Plain prose with `<Code>` in a span and {count} items, x < y.',
    ].join('\n')
    const prose = proseOf(doc)
    expect(prose.length).toBe(doc.length)
    expect(prose).not.toContain('Tabs')
    expect(prose).not.toContain('defaultValue')
    expect(prose).not.toContain('calls')
    expect(prose).not.toContain('{count}')
    expect(prose).toContain('Audit my account')
    expect(prose).toContain('Audit my cloud account. What is out of date?')
    expect(prose).toContain('`<Code>`')
    expect(prose).toContain('x < y')
    expect(findQuote(prose, 'Audit my account')).toEqual(findQuote(doc, 'Audit my account'))
  })

  it("keeps a value's name where the page fills it in, so the reader does not call it blank", () => {
    const doc = "So far we've suspended **{NUMBER_ACCOUNTS_SUSPENDED} accounts** since {frontmatter.date}{' '}and {items.map((x) => x)} more."
    const prose = proseOf(doc)
    expect(prose.length).toBe(doc.length)
    expect(prose).toContain('**[NUMBER_ACCOUNTS_SUSPENDED] accounts**')
    expect(prose).toContain('since [frontmatter.date]')
    expect(prose).not.toContain("' '")
    expect(prose).not.toContain('items.map')
    // A quote the model copies with the marker in it lands on the braces in the draft, at the same place.
    const quote = "we've suspended **[NUMBER_ACCOUNTS_SUSPENDED] accounts**"
    expect(findQuote(doc, quote)).toEqual(findQuote(prose, quote))
    expect(findQuote(doc, quote)).not.toBeNull()
  })

  it('leaves a same-length marker where a self-closing component stands', () => {
    const doc = [
      'Set it up like so:',
      '',
      '<ConfigSnippet file="config.yml" />',
      '',
      '<Steps',
      '  of={["install", "run"]}',
      '/>',
      '',
      '<Tabs defaultValue="audit">',
      '<Tab value="audit">Audit my account</Tab>',
      '</Tabs>',
      'A <br /> break.',
    ].join('\n')
    const prose = proseOf(doc)
    expect(prose.length).toBe(doc.length)
    expect(prose).toContain('[ConfigSnippet]')
    expect(prose).not.toContain('config.yml')
    // A tag that closes on a later line puts the marker on the first of its lines with room for it.
    expect(prose.split('\n')[4]).toBe('      ')
    expect(prose.split('\n')[5]).toMatch(/^\[Steps\] +$/)
    expect(prose).not.toContain('install')
    // Wrapping tags keep their text and leave no marker; a tag shorter than its name leaves spaces.
    expect(prose).not.toContain('[Tabs]')
    expect(prose).toContain('Audit my account')
    expect(prose).not.toContain('[br]')
    expect(prose.split('\n')[11]).toBe('A        break.')
    expect(findQuote(prose, 'Audit my account')).toEqual(findQuote(doc, 'Audit my account'))
  })

  it('does not treat a later --- pair as frontmatter', () => {
    const doc = 'Intro\n---\nkey: value\n---\n'
    expect(proseOf(doc)).toBe(doc)
  })
})

describe('heuristicCritic on MDX', () => {
  it('does not count a component block as a long paragraph', async () => {
    const words = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')
    const doc = ['<Tabs>', ...Array.from({ length: 5 }, (_, i) => `<Tab value="${i}">${words}</Tab>`), '</Tabs>', '', 'Short prose.'].join('\n')
    const brief = { ...emptyBrief(), purpose: 'p', audience: 'a', promise: 'x', flow: ['one'] }
    const drafts = await allDrafts(heuristicCritic, { doc: proseOf(doc), brief, prior: [], depth: 'line' })
    expect(drafts.filter((d) => d.body.startsWith('This paragraph runs'))).toEqual([])
  })
})
