import { describe, expect, it } from 'vitest'
import type { CommandRequest, CommandRunner } from './cli.js'
import { claudeResearchArgs, mcpAllowRule, parseMcpList, research, researchSchema, toolLabel } from './research.js'

const MCP_LIST = 'Checking MCP server health…\n\nhex: node /srv/hex.js - ✔ Connected\nnotion: https://mcp.notion.com/mcp (HTTP) - ✘ Failed to connect\n'
const DOC = 'Endpoints come up fast. Most agents connect in under a second.'

function runnerReplying(stdout: string, code = 0) {
  const calls: CommandRequest[] = []
  const runner: CommandRunner = {
    async run(req) {
      // `claude mcp list`, as 2.1.331 prints it, comes before a lookup that uses a server.
      if (req.args[0] === 'mcp') return { code: 0, stdout: MCP_LIST, stderr: '', files: {} }
      calls.push(req)
      return { code, stdout, stderr: code ? 'boom' : '', files: {} }
    },
    async detect() {
      return '2.1.0'
    },
  }
  return { runner, calls }
}

/** The event stream `claude -p --output-format stream-json --verbose` writes, one JSON object per line. */
const stream = (...events: unknown[]) => events.map((e) => JSON.stringify(e)).join('\n') + '\n'
const toolUse = (name: string, input: Record<string, unknown>) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } })
const result = (structured_output: unknown, extra: Record<string, unknown> = {}) => ({ type: 'result', subtype: 'success', is_error: false, structured_output, ...extra })

const arg = (a: string[], flag: string) => a[a.indexOf(flag) + 1]

describe('claudeResearchArgs', () => {
  it('reads the chosen folders with read-only tools and allows only the named servers', () => {
    const a = claudeResearchArgs({
      sources: { folders: ['/src/api', '/src/site'], mcpServers: ['hex', 'claude.ai Hex'] },
      instructions: 'sys',
      schema: researchSchema,
      model: 'opus',
    })
    expect(arg(a, '--tools')).toBe('Read,Grep,Glob')
    expect(arg(a, '--permission-mode')).toBe('dontAsk')
    expect(arg(a, '--allowedTools')).toBe('mcp__hex__*,mcp__claude_ai_Hex__*')
    expect(a.filter((x, i) => a[i - 1] === '--add-dir')).toEqual(['/src/api', '/src/site'])
    expect(arg(a, '--output-format')).toBe('stream-json')
    expect(a).toContain('--verbose')
    expect(a).toContain('--no-session-persistence')
    expect(arg(a, '--model')).toBe('opus')
    // Nothing that runs commands, writes, or reaches the web is ever named or approved.
    expect(a.join(' ')).not.toMatch(/Bash|Edit|Write|WebFetch|WebSearch|bypassPermissions|dangerously/)
  })

  it('gives no built-in tools at all when only MCP servers are chosen', () => {
    const a = claudeResearchArgs({ sources: { folders: [], mcpServers: ['hex'] }, instructions: '', schema: researchSchema })
    expect(arg(a, '--tools')).toBe('')
    expect(a).not.toContain('--add-dir')
    expect(a).not.toContain('--disallowedTools')
  })

  it('shuts out every MCP server when only folders are chosen', () => {
    const a = claudeResearchArgs({ sources: { folders: ['/src/api'], mcpServers: [] }, instructions: '', schema: researchSchema })
    expect(arg(a, '--disallowedTools')).toBe('mcp__*')
    expect(a).not.toContain('--allowedTools')
  })

  it('denies every server the writer did not choose, by name', () => {
    const a = claudeResearchArgs({ sources: { folders: [], mcpServers: ['hex'] }, knownServers: ['hex', 'notion', 'claude.ai Gmail'], instructions: '', schema: researchSchema })
    expect(arg(a, '--allowedTools')).toBe('mcp__hex__*')
    expect(arg(a, '--disallowedTools')).toBe('mcp__notion__*,mcp__claude_ai_Gmail__*')
  })

  it('shows a claude.ai connector tool by the name the writer knows', () => {
    expect(toolLabel('mcp__claude_ai_Hex__search_context')).toBe('Hex · search_context')
    expect(toolLabel('mcp__hex__run_sql')).toBe('hex · run_sql')
    expect(toolLabel('pkg/agent/dial.go:40-60')).toBe('pkg/agent/dial.go:40-60')
  })

  it('names a server the way Claude Code names its tools', () => {
    expect(mcpAllowRule('my.server name')).toBe('mcp__my_server_name__*')
  })
})

describe('research', () => {
  const sources = { folders: ['/Users/writer/api'], repos: [], mcpServers: ['hex'] }

  it('returns the answer with its cited sources and the lookups the CLI actually made', async () => {
    const { runner, calls } = runnerReplying(
      stream(
        { type: 'system', subtype: 'init' },
        toolUse('Grep', { pattern: 'ConnectTimeout', path: '/Users/writer/api/pkg' }),
        toolUse('Read', { file_path: '/Users/writer/api/pkg/agent/dial.go', offset: 40, limit: 21 }),
        toolUse('mcp__hex__run_sql', { sql: 'select p50 from connects' }),
        toolUse('StructuredOutput', { answer: 'x' }),
        result({
          answer: 'The agent times out after 10s; the median connect last month was 310ms.',
          found: true,
          sources: [
            { ref: 'pkg/agent/dial.go:40-60', detail: 'ConnectTimeout = 10 * time.Second' },
            { ref: 'hex · run_sql', detail: 'select p50 from connects' },
          ],
        }),
      ),
    )
    const msg = await research(runner, {
      question: 'How long does an agent wait to connect?',
      transcript: [{ role: 'writer', text: 'Is "under a second" true?' }],
      doc: DOC,
      brief: null,
      note: null,
      sources,
    })
    expect(msg.role).toBe('reader')
    expect(msg.text).toContain('10s')
    expect(msg.research?.found).toBe(true)
    expect(msg.research?.sources.map((s) => s.ref)).toEqual(['pkg/agent/dial.go:40-60', 'hex · run_sql'])
    expect(msg.research?.calls).toEqual([
      'Grep "ConnectTimeout" in api/pkg',
      'Read api/pkg/agent/dial.go:40-60',
      'hex · run_sql {"sql":"select p50 from connects"}',
    ])
    // The writer's other server is shut out by name, so the model never sees its tools.
    expect(arg(calls[0]!.args, '--disallowedTools')).toBe('mcp__notion__*')
    const stdin = calls[0]!.stdin!
    expect(stdin).toContain('How long does an agent wait to connect?')
    expect(stdin).toContain('/Users/writer/api')
    expect(stdin).toContain('- hex')
    expect(stdin).toContain('Is "under a second" true?')
    expect(stdin).toContain(DOC)
  })

  it('says it ran out of turns instead of returning a half answer', async () => {
    const { runner } = runnerReplying(stream({ type: 'result', subtype: 'error_max_turns', is_error: true }))
    await expect(research(runner, { question: 'q', transcript: [], doc: DOC, brief: null, note: null, sources })).rejects.toThrow(/ran out of turns/)
  })

  it('reports the exit and stderr when the CLI fails before answering', async () => {
    const { runner } = runnerReplying('', 1)
    await expect(research(runner, { question: 'q', transcript: [], doc: DOC, brief: null, note: null, sources })).rejects.toMatchObject({
      code: 'cli_exit',
      message: expect.stringContaining('boom'),
    })
  })

  it('keeps an answer given as plain text, with no sources', async () => {
    const { runner } = runnerReplying(stream(result(undefined, { result: 'Try: "Agents connect before you finish reading this sentence."' })))
    const msg = await research(runner, { question: 'q', transcript: [], doc: DOC, brief: null, note: null, sources })
    expect(msg.research).toEqual({ sources: [], calls: [], found: true })
  })

  it('refuses to run with nothing to read', async () => {
    const { runner, calls } = runnerReplying('')
    await expect(
      research(runner, { question: 'q', transcript: [], doc: DOC, brief: null, note: null, sources: { folders: [], repos: ['a/b'], mcpServers: [] } }),
    ).rejects.toThrow(/Choose a folder/)
    expect(calls).toHaveLength(0)
  })
})

describe('research with a repo', () => {
  it('reads a synced clone as a folder and names it by its repo', async () => {
    const { runner, calls } = runnerReplying(stream(result({ answer: 'Ten seconds.', found: true, sources: [] })))
    await research(runner, {
      question: 'q',
      transcript: [],
      doc: DOC,
      brief: null,
      note: null,
      sources: { folders: [], repos: ['acme/api'], mcpServers: [] },
      clones: { 'acme/api': '/data/repos/acme/api', 'gone/repo': '/data/repos/gone/repo' },
    })
    const a = calls[0]!.args
    // A clone for a repo the writer has since removed is not read.
    expect(a.filter((x, i) => a[i - 1] === '--add-dir')).toEqual(['/data/repos/acme/api'])
    expect(arg(a, '--tools')).toBe('Read,Grep,Glob')
    expect(calls[0]!.stdin).toContain('- acme/api: /data/repos/acme/api')
  })
})

describe('parseMcpList', () => {
  it('reads server names from claude mcp list and skips the banner', () => {
    const out = `Checking MCP server health...

hex: https://app.hex.tech/mcp (HTTP) - ✓ Connected
linear: npx -y mcp-remote https://mcp.linear.app/sse - ✗ Failed to connect
claude.ai Gmail: https://gmail.mcp.claude.com/mcp - ! Needs authentication
`
    expect(parseMcpList(out)).toEqual(['hex', 'linear', 'claude.ai Gmail'])
  })
})
