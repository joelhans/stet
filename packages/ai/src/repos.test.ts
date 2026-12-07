import { describe, expect, it } from 'vitest'
import type { CommandRequest, CommandRunner } from '@stet/core'
import { clonePath, GIT_FETCH, GIT_RESET, parseRepo, syncRepo } from './repos.js'

describe('parseRepo', () => {
  it('takes a name, a URL, a deep URL, or an SSH remote', () => {
    expect(parseRepo('acme/api')).toBe('acme/api')
    expect(parseRepo(' https://github.com/acme/site.git ')).toBe('acme/site')
    expect(parseRepo('https://github.com/joelhans/stet/tree/main/apps')).toBe('joelhans/stet')
    expect(parseRepo('git@github.com:joelhans/stet.git')).toBe('joelhans/stet')
  })
  it('refuses anything that could leave the repos folder or is not a repo', () => {
    expect(parseRepo('acme')).toBeNull()
    expect(parseRepo('a/b/c')).toBeNull()
    expect(parseRepo('../../etc')).toBeNull()
    expect(parseRepo('owner/..')).toBeNull()
    expect(parseRepo('https://gitlab.com/a/b')).toBeNull()
  })
})

describe('syncRepo', () => {
  function runner() {
    const calls: CommandRequest[] = []
    const r: CommandRunner = {
      async run(req) {
        calls.push(req)
        const stdout = req.args[0] === 'log' ? 'abc123 2026-11-23T10:00:00-07:00\n' : ''
        return { code: 0, stdout, stderr: '', files: {} }
      },
      async detect() {
        return 'x'
      },
    }
    return { r, calls }
  }
  const dir = clonePath('/data/', 'acme/api')

  it('clones shallow through gh the first time', async () => {
    const { r, calls } = runner()
    const state = await syncRepo(r, { slug: 'acme/api', dir, exists: false })
    expect(dir).toBe('/data/repos/acme/api')
    expect(calls[0]).toMatchObject({ program: 'gh', args: ['repo', 'clone', 'acme/api', dir, '--', '--depth', '1', '--single-branch'] })
    expect(state).toEqual({ commit: 'abc123', date: '2026-11-23T10:00:00-07:00' })
  })

  it('updates an existing clone with fetch and reset inside it, using gh for credentials', async () => {
    const { r, calls } = runner()
    await syncRepo(r, { slug: 'acme/api', dir, exists: true })
    expect(calls.map((c) => [c.program, c.cwd, c.args])).toEqual([
      ['git', dir, GIT_FETCH],
      ['git', dir, GIT_RESET],
      ['git', dir, ['log', '-1', '--format=%H %cI']],
    ])
    expect(GIT_FETCH).toContain('credential.helper=!gh auth git-credential')
  })

  it('stops at the first failure', async () => {
    const calls: string[] = []
    const r: CommandRunner = {
      async run(req) {
        calls.push(req.args.join(' '))
        return { code: 128, stdout: '', stderr: 'fatal: could not read from remote', files: {} }
      },
      async detect() {
        return 'x'
      },
    }
    await expect(syncRepo(r, { slug: 'a/b', dir, exists: true })).rejects.toThrow(/could not read from remote/)
    expect(calls).toHaveLength(1)
  })
})
