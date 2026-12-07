/**
 * Repos a lookup may read without the writer keeping a clone: Stet keeps its
 * own shallow clone of each under its data folder (`repos/<owner>/<repo>`)
 * and brings it up to date before a lookup. The first clone is `gh repo
 * clone`, through the writer's own `gh` login; updates are `git fetch` and
 * `git reset`, with `gh` as the credential helper so a private repo needs no
 * other login. The desktop shell runs `git` with exactly these arguments and
 * only inside that folder (`GIT_ALLOWED` in `src-tauri/src/commands.rs`).
 */
import { runOrThrow, type CommandRunner } from '@stet/core'

/** `owner/repo` from what the writer pasted: the name itself, a github.com URL, or an SSH remote. Null when it is none of those. */
export function parseRepo(input: string): string | null {
  const s = input.trim().replace(/\.git$/, '').replace(/\/+$/, '')
  const m = /^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:|github\.com\/)?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)(?:\/.*)?$/.exec(s)
  if (!m || m[2] === '.' || m[2] === '..') return null
  // A URL may go on to a file or a tree; only the repo matters. A bare `a/b/c` is not a repo.
  if (!/^(https?:|git@|github\.com)/.test(s) && s.split('/').length !== 2) return null
  return `${m[1]}/${m[2]}`
}

/** Where Stet keeps its clone of `slug` under the app's data folder. */
export const clonePath = (dataDir: string, slug: string) => `${dataDir.replace(/[\\/]+$/, '')}/repos/${slug}`

/** The three git commands Stet runs, word for word as the desktop shell allows them. */
export const GIT_FETCH = ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'fetch', '--quiet', '--depth', '1', '--no-tags', 'origin', 'HEAD']
export const GIT_RESET = ['reset', '--quiet', '--hard', 'FETCH_HEAD']
export const GIT_HEAD = ['log', '-1', '--format=%H %cI']

/** The commit a clone sits at, and when it was made. */
export interface CloneState {
  commit: string
  date: string
}

async function head(runner: CommandRunner, dir: string, signal?: AbortSignal): Promise<CloneState> {
  const res = await runOrThrow(runner, { program: 'git', args: GIT_HEAD, cwd: dir }, signal)
  const [commit = '', date = ''] = res.stdout.trim().split(' ')
  return { commit, date }
}

/**
 * Clone `slug` into `dir` when there is no clone yet, otherwise bring the
 * clone to the tip of the default branch. Resolves to where it now sits.
 */
export async function syncRepo(runner: CommandRunner, opts: { slug: string; dir: string; exists: boolean; signal?: AbortSignal }): Promise<CloneState> {
  if (!opts.exists) {
    await runOrThrow(runner, { program: 'gh', args: ['repo', 'clone', opts.slug, opts.dir, '--', '--depth', '1', '--single-branch'] }, opts.signal)
  } else {
    await runOrThrow(runner, { program: 'git', args: GIT_FETCH, cwd: opts.dir }, opts.signal)
    await runOrThrow(runner, { program: 'git', args: GIT_RESET, cwd: opts.dir }, opts.signal)
  }
  return head(runner, opts.dir, opts.signal)
}

/** Where an existing clone sits, without touching the network. */
export const cloneState = (runner: CommandRunner, dir: string, signal?: AbortSignal) => head(runner, dir, signal)
