/**
 * Model clients that run the vendor's own CLI as a child process.
 *
 * Why: Anthropic forbids third-party apps from offering claude.ai login or
 * routing requests through a Pro/Max plan's OAuth token, but running the
 * user's own `claude` binary with the login they did themselves is ordinary
 * Claude Code use and draws from their plan. `codex exec` likewise reuses the
 * ChatGPT login from `codex login`. This app never sees a credential.
 *
 * Each call is one process: no tools, no session files, a temp dir as cwd so
 * the CLI finds no CLAUDE.md, hooks, or rules from the user's projects. The
 * process is spawned by the platform (Tauri on desktop); this module only
 * decides the arguments and reads the result.
 */
import type { CommandRequest, CommandResult, CommandRunner } from '@stet/core'
import { ModelError, type GenerateJsonRequest, type InputMessage, type ModelClient } from './client.js'

export type { CommandRequest, CommandResult, CommandRunner }

/** Claude Code's binary and Codex's binary. The user installs and logs into them. */
export const CLI_PROGRAMS = { claude: 'claude', codex: 'codex' } as const

/**
 * One prompt from a conversation. The CLIs take a single prompt, so a
 * multi-turn conversation about a note is replayed as a labelled transcript.
 */
export function renderInput(input: InputMessage[]): string {
  if (input.length === 1 && input[0]!.role === 'user') return input[0]!.content
  const lines = input.map((m) => `${m.role === 'user' ? 'Writer' : 'You'}:\n${m.content}`)
  return `The conversation so far. Reply with the next turn only.\n\n${lines.join('\n\n')}`
}

export function createClaudeCliClient(runner: CommandRunner, opts: { model?: string } = {}): ModelClient {
  return {
    async generateJson(req: GenerateJsonRequest) {
      const args = [
        '-p',
        '--output-format',
        'json',
        '--json-schema',
        JSON.stringify(req.schema.schema),
        '--system-prompt',
        req.instructions,
        '--tools',
        '',
        '--no-session-persistence',
      ]
      if (opts.model) args.push('--model', opts.model)
      const res = await runner.run({ program: CLI_PROGRAMS.claude, args, stdin: renderInput(req.input) }, req.signal)
      return parseClaudeResult(res)
    },
  }
}

export function parseClaudeResult(res: CommandResult): unknown {
  let out: ClaudeResult
  try {
    out = JSON.parse(res.stdout.trim()) as ClaudeResult
  } catch {
    if (res.code !== 0) throw new ModelError(`claude exited ${res.code}: ${res.stderr.trim().slice(0, 500)}`, 'cli_exit', res.code)
    throw new ModelError(`claude returned something other than JSON: ${res.stdout.slice(0, 200)}`, 'invalid_json')
  }
  if (out.is_error || (out.subtype && out.subtype !== 'success')) {
    const detail = typeof out.result === 'string' ? out.result : ''
    throw new ModelError(detail || `claude run ended with ${out.subtype ?? 'an error'}`, out.subtype ?? 'cli_error')
  }
  if (out.structured_output !== undefined) return out.structured_output
  if (typeof out.result === 'string') {
    try {
      return JSON.parse(out.result)
    } catch {
      /* fall through */
    }
  }
  throw new ModelError('claude returned no structured output', 'no_structured_output')
}

interface ClaudeResult {
  type?: string
  subtype?: string
  is_error?: boolean
  result?: unknown
  structured_output?: unknown
}

export function createCodexCliClient(runner: CommandRunner, opts: { model?: string } = {}): ModelClient {
  return {
    async generateJson(req: GenerateJsonRequest) {
      const args = [
        'exec',
        '--ephemeral',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '--color',
        'never',
        '-C',
        '{dir}',
        '--output-schema',
        '{dir}/schema.json',
        '-o',
        '{dir}/out.json',
      ]
      if (opts.model) args.push('--model', opts.model)
      args.push('-')
      const res = await runner.run(
        {
          program: CLI_PROGRAMS.codex,
          args,
          stdin: `# Instructions\n\n${req.instructions}\n\n# Input\n\n${renderInput(req.input)}`,
          files: { 'schema.json': JSON.stringify(req.schema.schema) },
          readFiles: ['out.json'],
        },
        req.signal,
      )
      return parseCodexResult(res)
    },
  }
}

export function parseCodexResult(res: CommandResult): unknown {
  if (res.code !== 0) throw new ModelError(`codex exited ${res.code}: ${res.stderr.trim().slice(0, 500)}`, 'cli_exit', res.code)
  const text = (res.files['out.json'] ?? res.stdout).trim()
  try {
    return JSON.parse(text)
  } catch {
    throw new ModelError(`codex returned something other than JSON: ${text.slice(0, 200)}`, 'invalid_json')
  }
}
