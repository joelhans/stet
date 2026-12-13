/**
 * A post that lives only in a pull request. Everything goes through the
 * writer's own `gh` login and GitHub's contents API: no clone, no checkout.
 * Stet pulls one file from the PR's branch, keeps a working copy in its own
 * data folder, and commits that file straight back to the branch.
 */
import { CommandError, runOrThrow, type CommandRunner } from '@stet/core'

export interface PullRequest {
  url: string
  number: number
  title: string
  /** Where commits go: the head branch in the head repository (the fork, for a PR from a fork). */
  owner: string
  repo: string
  branch: string
  /** Markdown files the PR adds or changes. */
  files: string[]
}

/** One file on a PR's branch, as the writer last pulled or committed it. */
export interface PrFile {
  url: string
  number: number
  title: string
  owner: string
  repo: string
  branch: string
  path: string
  /** Blob sha of the version the working copy starts from; GitHub refuses a commit made against any other. */
  sha: string
  /** That version's text. The working copy differs from it when there is something to commit. */
  base: string
}

const PR_URL = /github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/
const MARKDOWN = /\.(md|mdx|markdown)$/i

export const isPrUrl = (input: string): boolean => PR_URL.test(input)

const contentsPath = (owner: string, repo: string, path: string) =>
  `repos/${owner}/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`

// The contents API speaks base64 of the file's bytes; posts are UTF-8 with curly quotes and dashes, which atob/btoa alone mangle.
const fromBase64 = (b64: string): string =>
  new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)))
function toBase64(text: string): string {
  let bin = ''
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b)
  return btoa(bin)
}

export async function fetchPullRequest(gh: CommandRunner, url: string): Promise<PullRequest> {
  const res = await runOrThrow(gh, {
    program: 'gh',
    args: ['pr', 'view', url.trim(), '--json', 'number,title,url,state,headRefName,headRepository,headRepositoryOwner,files'],
  })
  const pr = JSON.parse(res.stdout) as {
    number: number
    title: string
    url: string
    state: string
    headRefName: string
    headRepository: { name: string } | null
    headRepositoryOwner: { login: string } | null
    files: { path: string; changeType?: string }[]
  }
  if (pr.state !== 'OPEN') throw new Error(`This pull request is ${pr.state.toLowerCase()}; Stet commits only to open ones.`)
  if (!pr.headRepository || !pr.headRepositoryOwner) throw new Error('The branch behind this pull request is gone.')
  return {
    url: pr.url,
    number: pr.number,
    title: pr.title,
    owner: pr.headRepositoryOwner.login,
    repo: pr.headRepository.name,
    branch: pr.headRefName,
    files: pr.files.filter((f) => f.changeType !== 'DELETED' && MARKDOWN.test(f.path)).map((f) => f.path),
  }
}

/** The file as it is on the branch now. */
export async function fetchFile(
  gh: CommandRunner,
  at: { owner: string; repo: string; branch: string; path: string },
): Promise<{ text: string; sha: string }> {
  const res = await runOrThrow(gh, {
    program: 'gh',
    args: ['api', `${contentsPath(at.owner, at.repo, at.path)}?ref=${encodeURIComponent(at.branch)}`],
  })
  const body = JSON.parse(res.stdout) as { content?: string; sha: string }
  if (body.content === undefined) throw new Error(`${at.path} is too large to open from GitHub.`)
  return { text: fromBase64(body.content), sha: body.sha }
}

/** A file in a commit, as GitHub lists it. */
export interface CommitFile {
  filename: string
  status: string
  previous_filename?: string
}

/**
 * Where `path` went in the commit that took it off the branch: the new name
 * when GitHub saw a rename, or, when the commit removed it and added exactly
 * one other Markdown file (a move that changed too much to read as a rename),
 * that file. Null when the commit does not say.
 */
export function renamedIn(files: CommitFile[], path: string): string | null {
  const renamed = files.find((f) => f.status === 'renamed' && f.previous_filename === path)
  if (renamed) return renamed.filename
  const removed = files.some((f) => f.status === 'removed' && f.filename === path)
  const added = files.filter((f) => f.status === 'added' && MARKDOWN.test(f.filename))
  return removed && added.length === 1 ? added[0]!.filename : null
}

/** The file's new path on the PR's branch after a move or rename, from the last commit there that touched its old path. */
export async function findRename(gh: CommandRunner, file: Pick<PrFile, 'owner' | 'repo' | 'branch' | 'path'>): Promise<string | null> {
  const query = `path=${encodeURIComponent(file.path)}&sha=${encodeURIComponent(file.branch)}&per_page=1`
  const log = await runOrThrow(gh, { program: 'gh', args: ['api', `repos/${file.owner}/${file.repo}/commits?${query}`] })
  const last = (JSON.parse(log.stdout) as { sha: string }[])[0]
  if (!last) return null
  const commit = await runOrThrow(gh, { program: 'gh', args: ['api', `repos/${file.owner}/${file.repo}/commits/${last.sha}`] })
  return renamedIn((JSON.parse(commit.stdout) as { files?: CommitFile[] }).files ?? [], file.path)
}

/** Commit `text` as the file on the PR's branch. Fails when the branch has a newer version than `file.sha`. */
export async function commitFile(gh: CommandRunner, file: PrFile, text: string, message: string): Promise<{ sha: string; commitUrl: string }> {
  const res = await gh.run({
    program: 'gh',
    args: ['api', '-X', 'PUT', contentsPath(file.owner, file.repo, file.path), '--input', '-'],
    stdin: JSON.stringify({ message, content: toBase64(text), sha: file.sha, branch: file.branch }),
  })
  if (res.code !== 0 && /HTTP 409/.test(res.stderr)) throw new Error(`${file.path} changed on ${file.branch} since you pulled it.`)
  if (res.code !== 0) throw new CommandError('gh', res)
  const body = JSON.parse(res.stdout) as { content: { sha: string }; commit: { html_url: string } }
  return { sha: body.content.sha, commitUrl: body.commit.html_url }
}
