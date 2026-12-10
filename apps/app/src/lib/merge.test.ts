import { describe, expect, it } from 'vitest'
import { hasConflictMarks, merge3 } from './merge.js'

const base = `# Title

Intro paragraph. It says one thing. Then another.

For a taste: we have cut many meetings.

## How we got here

Old history paragraph.
`

describe('merge3', () => {
  it('keeps edits here and brings in the branch’s edits to other paragraphs', () => {
    const mine = base
      .replace('For a taste: we have cut many meetings.', '{/* EDITOR: unconfirmed */}\n\nFor a taste: we have cut 412 meetings.')
    const theirs = base.replace('Old history paragraph.', 'New history paragraph, rewritten upstream.')
    expect(merge3(base, mine, theirs, 'blog/x')).toEqual({
      text: `# Title

Intro paragraph. It says one thing. Then another.

{/* EDITOR: unconfirmed */}

For a taste: we have cut 412 meetings.

## How we got here

New history paragraph, rewritten upstream.
`,
      conflicts: 0,
    })
  })

  it('combines edits to different sentences of one paragraph', () => {
    const mine = base.replace('It says one thing.', 'It says exactly one thing.')
    const theirs = base.replace('Then another.', 'Then a third.')
    const out = merge3(base, mine, theirs, 'b')
    expect(out.conflicts).toBe(0)
    expect(out.text).toContain('Intro paragraph. It says exactly one thing. Then a third.\n')
  })

  it('marks a sentence both sides rewrote, keeping both and everything else', () => {
    const mine = base.replace('Then another.', 'Then mine.').replace('Old history', 'My history')
    const theirs = base.replace('Then another.', 'Then theirs.').replace('# Title', '# Better title')
    const out = merge3(base, mine, theirs, 'blog/x')
    expect(out.conflicts).toBe(1)
    expect(out.text).toBe(`# Better title

<<<<<<< yours
Intro paragraph. It says one thing. Then mine.
=======
Intro paragraph. It says one thing. Then theirs.
>>>>>>> blog/x

For a taste: we have cut many meetings.

## How we got here

My history paragraph.
`)
    expect(hasConflictMarks(out.text)).toBe(true)
  })

  it('takes a change both sides made the same way once', () => {
    const both = base.replace('Old history', 'Same new history')
    expect(merge3(base, both + 'Mine at the end.\n', both, 'b')).toEqual({ text: both + 'Mine at the end.\n', conflicts: 0 })
  })

  it('leaves ordinary prose alone when asked about markers', () => {
    expect(hasConflictMarks('A line\n=======\nof setext heading')).toBe(false)
  })
})
