import { describe, expect, it } from 'vitest'
import type { CommandRunner } from '@stet/core'
import { commentedText, fetchReview } from './github.js'

const who = (login: string, type = 'User') => ({ __typename: type, login, avatarUrl: `https://avatars.example/${login}` })
const HUNK = '@@ -10,4 +10,5 @@ intro\n We added guest checkout in 2023.\n-Old line.\n+So guest checkout is where the fraud lives.\n+\n+The fraud check blocks stolen cards.'

const runner = (pr: object, seen: string[][] = []): CommandRunner => ({
  run: async (cmd) => (seen.push(cmd.args), { code: 0, stdout: JSON.stringify({ data: { repository: { pullRequest: pr } } }), stderr: '', files: {} }),
  detect: async () => 'gh',
})

describe('commentedText', () => {
  it('takes the commented lines from the end of the hunk, on the new side, skipping a blank last line', () => {
    expect(commentedText(HUNK, 1)).toBe('The fraud check blocks stolen cards.')
    expect(commentedText(HUNK + '\n+', 1)).toBe('The fraud check blocks stolen cards.')
    expect(commentedText(HUNK, 3)).toBe('So guest checkout is where the fraud lives.\n\nThe fraud check blocks stolen cards.')
  })
})

describe('fetchReview', () => {
  it("reads the base repo's PR and keeps other people's comments on this file", async () => {
    const args: string[][] = []
    const review = await fetchReview(
      runner(
        {
          author: { login: 'joel' },
          reviews: { nodes: [{ databaseId: 1, body: 'Reads like evidence, not a story.', url: 'r1', author: who('theo') }, { databaseId: 2, body: '', url: 'r2', author: who('dana') }] },
          comments: { nodes: [{ databaseId: 3, body: 'Thanks all!', url: 'c3', author: who('joel') }, { databaseId: 4, body: 'Preview ready', url: 'c4', author: who('vercel', 'Bot') }] },
          reviewThreads: {
            nodes: [
              { isResolved: true, path: 'post.md', line: 14, originalLine: 14, startLine: null, diffSide: 'RIGHT', comments: { nodes: [{ databaseId: 5, body: 'Typo?', url: 't5', diffHunk: HUNK, author: who('dana') }, { databaseId: 6, body: 'Fixed', url: 't6', author: who('joel') }] } },
              { isResolved: false, path: 'other.md', line: 3, diffSide: 'RIGHT', comments: { nodes: [{ databaseId: 7, body: 'Elsewhere', url: 't7', diffHunk: HUNK, author: who('dana') }] } },
              { isResolved: false, path: 'post.md', line: 11, diffSide: 'LEFT', comments: { nodes: [{ databaseId: 8, body: 'Removed line', url: 't8', diffHunk: HUNK, author: who('dana') }] } },
              { isResolved: false, path: 'post.md', line: 12, diffSide: 'RIGHT', comments: { nodes: [{ databaseId: 9, body: 'Note to self', url: 't9', diffHunk: HUNK, author: who('joel') }] } },
            ],
          },
        },
        args,
      ),
      { url: 'https://github.com/acme/blog/pull/42', number: 42, path: 'post.md' },
    )
    expect(args[0]).toEqual(expect.arrayContaining(['graphql', 'owner=acme', 'repo=blog', 'number=42']))
    expect(review.summaries.map((s) => [s.id, s.login])).toEqual([['gh:1', 'theo']])
    expect(review.threads).toEqual([
      { id: 'gh:5', login: 'dana', avatar: 'https://avatars.example/dana', url: 't5', body: 'Typo?', quote: 'The fraud check blocks stolen cards.', line: 14, resolved: true, replies: [{ login: 'joel', avatar: 'https://avatars.example/joel', body: 'Fixed' }] },
    ])
  })
})
