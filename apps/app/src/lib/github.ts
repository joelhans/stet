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
  /** Review comments already brought into Stet (`ReviewComment.id`), so each arrives once, as a note or as part of a reviewer's pass. */
  seen?: string[]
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

/** Someone's comment on the pull request, as Stet keeps it: who, where it lives on GitHub, and what they said. */
export interface ReviewComment {
  /** `gh:` and GitHub's id for the comment, so the same comment is the same note or part of the same pass. */
  id: string
  login: string
  avatar: string
  url: string
  body: string
}

/** A conversation on lines of the post: its first comment, the words it was left on, and the replies under it. */
export interface ReviewThread extends ReviewComment {
  /** The commented lines as they read in the diff, the note's anchor. */
  quote: string
  /** The commented (last) line in the head version, or null when the thread is outdated. */
  line: number | null
  resolved: boolean
  replies: { login: string; avatar: string; body: string }[]
}

/** What reviewers left on the pull request for one file: summaries and conversation (the big picture), and threads on its lines. */
export interface Review {
  summaries: ReviewComment[]
  threads: ReviewThread[]
}

const REVIEW_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      author { login }
      reviews(first: 100) { nodes { databaseId body url author { __typename login avatarUrl(size: 48) } } }
      comments(first: 100) { nodes { databaseId body url author { __typename login avatarUrl(size: 48) } } }
      reviewThreads(first: 100) {
        nodes {
          isResolved path line originalLine startLine originalStartLine diffSide
          comments(first: 50) { nodes { databaseId body url diffHunk author { __typename login avatarUrl(size: 48) } } }
        }
      }
    }
  }
}`

type Author = { __typename?: string; login: string; avatarUrl: string } | null
type GhComment = { databaseId: number; body: string; url: string; author: Author; diffHunk?: string }

/**
 * The words a line comment was left on, from its diff hunk: the hunk ends
 * at the commented line, so its last `count` lines on the new side are
 * them. A comment on a blank line takes the nearest line above with words.
 */
export function commentedText(hunk: string, count: number): string {
  const lines = hunk
    .split('\n')
    .filter((l) => !l.startsWith('@@') && !l.startsWith('-') && !l.startsWith('\\'))
    .map((l) => l.slice(1))
  let end = lines.length
  while (end > 0 && !lines[end - 1]!.trim()) end--
  return lines
    .slice(Math.max(0, end - Math.max(1, count)), end)
    .join('\n')
    .trim()
}

/**
 * Every review comment on the pull request that is about `file.path`, read
 * through the writer's `gh` login (GraphQL, one call). Read only: Stet never
 * writes to the pull request. Comments from the PR's author and from bots
 * are left out (the author's own replies stay in their threads), and so are
 * comments on lines the PR removed, which the draft no longer has.
 */
export async function fetchReview(gh: CommandRunner, file: Pick<PrFile, 'url' | 'number' | 'path'>): Promise<Review> {
  const [, owner, repo] = /github\.com\/([\w.-]+)\/([\w.-]+)\/pull\//.exec(file.url) ?? []
  if (!owner || !repo) throw new Error(`Not a pull request: ${file.url}`)
  const res = await runOrThrow(gh, {
    program: 'gh',
    args: ['api', 'graphql', '-f', `query=${REVIEW_QUERY}`, '-F', `owner=${owner}`, '-F', `repo=${repo}`, '-F', `number=${file.number}`],
  })
  const pr = (JSON.parse(res.stdout) as { data?: { repository?: { pullRequest?: Record<string, any> | null } } }).data?.repository?.pullRequest
  if (!pr) throw new Error(`Could not read the review on #${file.number}.`)
  const writer = pr.author?.login as string | undefined
  const someoneElse = (a: Author): a is NonNullable<Author> => !!a && a.__typename !== 'Bot' && !a.login.endsWith('[bot]') && a.login !== writer
  const comment = (c: GhComment): ReviewComment => ({ id: `gh:${c.databaseId}`, login: c.author!.login, avatar: c.author!.avatarUrl, url: c.url, body: c.body.trim() })
  const summaries = [...(pr.reviews?.nodes ?? []), ...(pr.comments?.nodes ?? [])]
    .filter((c: GhComment) => someoneElse(c.author) && c.body.trim())
    .map(comment)
  const threads = (pr.reviewThreads?.nodes ?? []).flatMap((t: any): ReviewThread[] => {
    const [first, ...rest] = (t.comments?.nodes ?? []) as GhComment[]
    if (t.path !== file.path || t.diffSide === 'LEFT' || !first || !someoneElse(first.author) || !first.body.trim()) return []
    const last = t.line ?? t.originalLine
    const start = t.line ? (t.startLine ?? t.line) : (t.originalStartLine ?? t.originalLine)
    const quote = commentedText(first.diffHunk ?? '', last && start ? last - start + 1 : 1)
    if (!quote) return []
    return [
      {
        ...comment(first),
        quote,
        line: t.line ?? null,
        resolved: !!t.isResolved,
        replies: rest.filter((c) => c.author && c.body.trim()).map((c) => ({ login: c.author!.login, avatar: c.author!.avatarUrl, body: c.body.trim() })),
      },
    ]
  })
  return { summaries, threads }
}
