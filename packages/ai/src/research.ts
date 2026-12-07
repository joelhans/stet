/**
 * Research: the writer asks the reader to look something up (how a feature
 * works in a codebase, a number from their data) and the answer arrives in
 * the thread they asked from, citing what it used.
 *
 * Claude only, through the same `claude` CLI the notes use, but a different
 * call: the folders the writer picked are added as read-only working
 * directories (Read, Grep, Glob; no shell, no edits, no web), the MCP servers
 * they named are allowed by name, and `dontAsk` denies anything else rather
 * than waiting for a prompt nobody can answer. The servers and their
 * credentials stay in the writer's own Claude Code setup; Stet passes only
 * their names. GitHub repos the writer names are cloned and kept fresh by
 * Stet itself (repos.ts) and read like folders. It runs only in answer to something the writer sent, when the
 * reply to it names a question to look up: a lookup is slow and costs far more of their plan than a note.
 *
 * The answer is facts, not wording. Nothing here reaches the draft.
 */
import { type Brief, type Impression, type Note } from '@stet/core'
import type { JsonSchema } from './client.js'
import { ModelError } from './client.js'
import { CLI_PROGRAMS, parseClaudeResult, type CommandResult, type CommandRunner } from './cli.js'
import { contextText, turnText, type DiscussionMessage, type Rewrite } from './discuss.js'

/**
 * What the writer lets a lookup read. Folders are absolute paths; repos are
 * `owner/repo` names Stet keeps its own clone of (repos.ts), read as folders
 * once synced; servers are names from their `claude mcp` setup.
 */
export interface ResearchSources {
  folders: string[]
  repos: string[]
  mcpServers: string[]
}

/** One thing the answer rests on: a file (with lines) or a tool (with the query). */
export interface ResearchSource {
  ref: string
  detail: string
}

/** Carried on the reader's message that answers a lookup. */
export interface Research {
  /** What the answer cites, as the reader reports it. */
  sources: ResearchSource[]
  /** Every lookup it actually made, from the CLI's own event stream. */
  calls: string[]
  /** False when it looked and could not find the answer. */
  found: boolean
}

export const hasResearchSources = (s: ResearchSources | null | undefined): s is ResearchSources =>
  !!s && (s.folders.length > 0 || s.repos.length > 0 || s.mcpServers.length > 0)

/** Read-only file tools. Never Bash, Edit, Write, WebFetch, or WebSearch. */
export const RESEARCH_TOOLS = ['Read', 'Grep', 'Glob'] as const

/** Enough room to search a large repo; a run that needs more is told to say what it found so far. */
export const RESEARCH_MAX_TURNS = 40

export const RESEARCH_INSTRUCTIONS = `You are the reader of a draft, and the writer has asked you to look something up so they can act on it. You have read-only access to the sources listed in the request: folders on their machine (search them with Grep and Glob, read files with Read) and the MCP servers named there. Use them to find the answer.

Rules you never break:
- Report facts, not wording. You never write, rewrite, or suggest words for the draft; the writer decides what to do with what you found.
- Answer from what you read in the sources, never from memory. If the sources do not settle it, say so plainly, say what you checked, and set found to false. Do not guess.
- Be brief by default: at most four sentences, about eighty words, plain prose, no lists, no headings. When the writer's last message asks for more (to walk them through it, the whole story, in full, in detail), give every fact the sources hold on it, in short plain paragraphs. Either way, lead with the answer: the number, the behavior, the name. Give the version, date, or condition it holds under when that matters.
- Cite every source the answer rests on: a file path relative to its folder with line numbers (pkg/tunnel/session.go:120-148), or the MCP tool you called with the query or arguments you gave it. Only cite what you actually opened or called.
- Read only; never try to change anything. Prefer a few targeted searches over reading whole trees.
- Before you say the sources do not settle it, search every folder and repo listed, not only the first one that looks likely; when found is false, name each one you searched.`

export const researchSchema: JsonSchema = {
  name: 'research_answer',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['answer', 'found', 'sources'],
    properties: {
      answer: { type: 'string', description: 'The facts that answer the question: about eighty words, or in full when the writer asked for detail. Never wording for the draft.' },
      found: { type: 'boolean', description: 'False when the sources did not settle the question.' },
      sources: {
        type: 'array',
        description: 'Every source the answer rests on.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['ref', 'detail'],
          properties: {
            ref: { type: 'string', description: 'A file path with line numbers, or the MCP tool name.' },
            detail: { type: 'string', description: 'What it showed, or the query or arguments given to the tool.' },
          },
        },
      },
    },
  },
}

/**
 * The allow rule for every tool of one MCP server. Claude Code names a
 * server's tools `mcp__<server>__<tool>`, with characters outside
 * [A-Za-z0-9_-] turned into underscores (a claude.ai connector named
 * "claude.ai Hex" becomes `claude_ai_Hex`).
 */
export const mcpAllowRule = (server: string) => `mcp__${server.replace(/[^A-Za-z0-9_-]/g, '_')}__*`

/**
 * The arguments for one lookup. `--tools` limits the built-in tools to the
 * read-only three (none when no folder is chosen; it does not touch MCP
 * tools), `--add-dir` makes each folder readable without a prompt,
 * `--allowedTools` pre-approves the named servers, and `dontAsk` denies every
 * other call. The event stream (`stream-json`, which needs `--verbose`) lets
 * the thread list the lookups that were really made.
 */
export function claudeResearchArgs(opts: {
  sources: Pick<ResearchSources, 'folders' | 'mcpServers'>
  /** Every server the writer's `claude` loads (`claude mcp list`); those not chosen are denied by name. */
  knownServers?: string[]
  instructions: string
  schema: JsonSchema
  model?: string
}): string[] {
  const { folders, mcpServers } = opts.sources
  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--json-schema',
    JSON.stringify(opts.schema.schema),
    '--system-prompt',
    opts.instructions,
    '--tools',
    folders.length ? RESEARCH_TOOLS.join(',') : '',
    '--permission-mode',
    'dontAsk',
    '--max-turns',
    String(RESEARCH_MAX_TURNS),
    '--no-session-persistence',
  ]
  for (const dir of folders) args.push('--add-dir', dir)
  // With no server chosen, none is reachable, even one the writer allows in their own settings.
  // Otherwise the chosen ones are allowed and every other one is denied by name: a deny of
  // mcp__* would win over the allow, and without a deny the model still sees the others' tools.
  if (mcpServers.length) {
    args.push('--allowedTools', mcpServers.map(mcpAllowRule).join(','))
    const chosen = new Set(mcpServers.map(mcpAllowRule))
    const others = [...new Set((opts.knownServers ?? []).map(mcpAllowRule))].filter((r) => !chosen.has(r))
    if (others.length) args.push('--disallowedTools', others.join(','))
  } else args.push('--disallowedTools', 'mcp__*')
  if (opts.model) args.push('--model', opts.model)
  return args
}

interface StreamEvent {
  type?: string
  message?: { content?: Array<{ type?: string; name?: string; input?: Record<string, unknown> }> }
}

/**
 * An MCP tool as the writer knows it: `mcp__claude_ai_Hex__search_context`
 * reads "Hex · search_context". Anything else comes back as it was.
 */
export function toolLabel(name: string): string {
  const m = /^mcp__(.+?)__(.+)$/.exec(name.trim())
  return m ? `${m[1]!.replace(/^claude_ai_/, '').replace(/_/g, ' ')} · ${m[2]}` : name.trim()
}

/** A tool call as one line: the file read, the search, or the server, tool, and arguments. */
export function describeCall(name: string, input: Record<string, unknown> = {}, folders: string[] = []): string {
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  // A path inside a chosen folder reads as that folder's name and the rest.
  const short = (p: string) => {
    const dir = folders.find((f) => p === f || p.startsWith(f.replace(/[\\/]+$/, '') + '/'))
    if (!dir) return p
    const base = dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? dir
    return `${base}${p.slice(dir.replace(/[\\/]+$/, '').length)}`
  }
  const clip = (s: string) => (s.length > 160 ? s.slice(0, 157) + '…' : s)
  switch (name) {
    case 'Read': {
      const offset = Number(input.offset)
      const limit = Number(input.limit)
      const lines = offset > 0 ? `:${offset}${limit > 0 ? `-${offset + limit - 1}` : ''}` : ''
      return `Read ${short(str(input.file_path))}${lines}`
    }
    case 'Grep':
      return clip(`Grep "${str(input.pattern)}"${input.path ? ` in ${short(str(input.path))}` : ''}${input.glob ? ` (${str(input.glob)})` : ''}`)
    case 'Glob':
      return clip(`Glob ${str(input.pattern)}${input.path ? ` in ${short(str(input.path))}` : ''}`)
  }
  if (name.startsWith('mcp__')) return clip(`${toolLabel(name)} ${JSON.stringify(input)}`)
  return name
}

/**
 * Reads the CLI's event stream: the tool calls the assistant made, and the
 * closing result, which carries the structured output as `--output-format
 * json` would. A run that ends without one is reported by its exit.
 */
export function parseClaudeStream(res: CommandResult, folders: string[] = []): { output: unknown; calls: string[] } {
  const calls: string[] = []
  let result: string | null = null
  for (const line of res.stdout.split('\n')) {
    if (!line.trim()) continue
    let ev: StreamEvent
    try {
      ev = JSON.parse(line) as StreamEvent
    } catch {
      continue
    }
    if (ev.type === 'assistant') {
      for (const block of ev.message?.content ?? []) {
        // StructuredOutput is how the answer itself is returned, not a lookup.
        if (block.type === 'tool_use' && block.name && block.name !== 'StructuredOutput') calls.push(describeCall(block.name, block.input, folders))
      }
    } else if (ev.type === 'result') result = line
  }
  if (result === null) {
    if (res.code !== 0) throw new ModelError(`claude exited ${res.code}: ${res.stderr.trim().slice(0, 500)}`, 'cli_exit', res.code)
    throw new ModelError('claude ended the lookup without an answer', 'no_result')
  }
  try {
    return { output: parseClaudeResult({ ...res, stdout: result }), calls }
  } catch (e) {
    // An answer in plain prose instead of the schema still answers; parseResearch takes it as text.
    if (e instanceof ModelError && e.code === 'no_structured_output') {
      const text = (JSON.parse(result) as { result?: unknown }).result
      if (typeof text === 'string' && text.trim()) return { output: text, calls }
    }
    if (e instanceof ModelError && e.code === 'error_max_turns') {
      throw new ModelError('The lookup ran out of turns before it found an answer. Ask something narrower.', e.code)
    }
    throw e
  }
}

/** Parses the answer; a run that answered in plain text instead of the schema still counts, with no sources. */
export function parseResearch(value: unknown): { answer: string; found: boolean; sources: ResearchSource[] } {
  const o = value as Record<string, unknown> | null
  const answer = typeof o?.answer === 'string' ? o.answer.trim() : typeof value === 'string' ? value.trim() : ''
  if (!answer) throw new ModelError('the lookup came back empty', 'empty')
  const sources = Array.isArray(o?.sources)
    ? o.sources.flatMap((s): ResearchSource[] => {
        const r = s as Record<string, unknown>
        return typeof r?.ref === 'string' && r.ref.trim() ? [{ ref: toolLabel(r.ref), detail: typeof r.detail === 'string' ? r.detail.trim() : '' }] : []
      })
    : []
  return { answer, found: o?.found !== false, sources }
}

const sourcesToText = (s: ResearchSources, clones: Record<string, string>) =>
  [
    s.folders.length ? `Folders (read-only):\n${s.folders.map((f) => `- ${f}`).join('\n')}` : '',
    Object.keys(clones).length
      ? `GitHub repos, cloned at their default branch (read-only):\n${Object.entries(clones).map(([slug, dir]) => `- ${slug}: ${dir}`).join('\n')}`
      : '',
    s.mcpServers.length ? `MCP servers:\n${s.mcpServers.map((m) => `- ${m}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n')

/**
 * One lookup, asked from a thread: about a note, a Shape point, or the piece. The
 * thread so far goes along so the question can lean on it ("how many, then?").
 * Resolves to the reader's message carrying the answer and its sources.
 */
export async function research(
  runner: CommandRunner,
  opts: {
    question: string
    transcript: DiscussionMessage[]
    doc: string
    brief: Brief | null
    note: Note | null
    /** The Shape point the thread is about, when it is one. */
    point?: string
    impression?: Impression | null
    /** A conversation about the whole piece during a rewrite: the draft set aside and the feedback. */
    rewrite?: Rewrite
    sources: ResearchSources
    /** Where each repo in `sources.repos` is cloned, once synced (repos.ts). A repo with no clone is left out. */
    clones?: Record<string, string>
    model?: string
    signal?: AbortSignal
  },
): Promise<DiscussionMessage> {
  const clones = Object.fromEntries(Object.entries(opts.clones ?? {}).filter(([slug]) => opts.sources.repos.includes(slug)))
  const readable = { ...opts.sources, folders: [...opts.sources.folders, ...Object.values(clones)] }
  if (readable.folders.length === 0 && readable.mcpServers.length === 0)
    throw new ModelError('Choose a folder, a repo, or an MCP server to research in Settings.', 'no_sources')
  const thread = opts.transcript.length
    ? `## The conversation so far\n${opts.transcript.map((m) => `${m.role === 'writer' ? 'Writer' : 'Reader'}: ${turnText(m)}`).join('\n')}`
    : ''
  const stdin = [
    contextText(opts),
    thread,
    `## Sources you may use\n${sourcesToText(opts.sources, clones)}`,
    `## Look this up\n${opts.question}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  // The writer's other servers load too; list them so they can be shut out. If the list cannot be read, dontAsk still refuses their calls.
  const knownServers = readable.mcpServers.length ? await listMcpServers(runner, opts.signal).catch(() => []) : []
  const res = await runner.run(
    {
      program: CLI_PROGRAMS.claude,
      args: claudeResearchArgs({ sources: readable, knownServers, instructions: RESEARCH_INSTRUCTIONS, schema: researchSchema, model: opts.model }),
      stdin,
    },
    opts.signal,
  )
  const { output, calls } = parseClaudeStream(res, readable.folders)
  const { answer, found, sources } = parseResearch(output)
  const msg: DiscussionMessage = { role: 'reader', text: answer, research: { sources, calls, found } }
  return msg
}

/**
 * The MCP servers the writer's `claude` knows outside any project (user
 * scope and claude.ai connectors), from `claude mcp list`. Lines read
 * `name: target - ✓ Connected`; anything else is skipped. Project-scope
 * servers do not load in a lookup, which runs outside every project.
 */
export function parseMcpList(stdout: string): string[] {
  const names: string[] = []
  for (const line of stdout.split('\n')) {
    const m = /^(\S[^:]*?):\s+\S.*\s-\s+\S/.exec(line.trim())
    if (m && !names.includes(m[1]!)) names.push(m[1]!)
  }
  return names
}

export async function listMcpServers(runner: CommandRunner, signal?: AbortSignal): Promise<string[]> {
  const res = await runner.run({ program: CLI_PROGRAMS.claude, args: ['mcp', 'list'] }, signal)
  if (res.code !== 0) throw new ModelError(`claude mcp list exited ${res.code}: ${res.stderr.trim().slice(0, 300)}`, 'cli_exit', res.code)
  return parseMcpList(res.stdout)
}
