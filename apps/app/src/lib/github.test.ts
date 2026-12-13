import { describe, expect, it } from 'vitest'
import { renamedIn } from './github.js'

describe('renamedIn', () => {
  const old = 'blog/anonymous-tunnels.mdx'

  it('follows a rename GitHub saw', () => {
    const files = [
      { filename: 'blog/other.mdx', status: 'modified' },
      { filename: 'blog/anon-tunnels/index.mdx', status: 'renamed', previous_filename: old },
    ]
    expect(renamedIn(files, old)).toBe('blog/anon-tunnels/index.mdx')
  })

  it('takes the one Markdown file added where the old one was removed', () => {
    const files = [
      { filename: old, status: 'removed' },
      { filename: 'blog/anon-tunnels/index.mdx', status: 'added' },
      { filename: 'blog/anon-tunnels/chart.png', status: 'added' },
    ]
    expect(renamedIn(files, old)).toBe('blog/anon-tunnels/index.mdx')
  })

  it('does not guess when the commit leaves it open', () => {
    expect(renamedIn([{ filename: 'blog/a.mdx', status: 'renamed', previous_filename: 'blog/b.mdx' }], old)).toBeNull()
    expect(renamedIn([{ filename: old, status: 'removed' }, { filename: 'a.md', status: 'added' }, { filename: 'b.md', status: 'added' }], old)).toBeNull()
    expect(renamedIn([{ filename: old, status: 'modified' }, { filename: 'a.md', status: 'added' }], old)).toBeNull()
  })
})
