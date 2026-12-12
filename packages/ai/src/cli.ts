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

/** A CLI failure the writer fixes outside Stet: the login ended, or the plan's usage ran out. */
export const SIGNED_OUT = 'signed_out'
export const USAGE_LIMIT = 'usage_limit'

const VENDOR = { claude: 'Claude', codex: 'ChatGPT' } as const
const LOGIN = { claude: 'claude auth login', codex: 'codex login' } as const

// Checked before the limit patterns: an ended login says "reached its time limit".
const SIGNED_OUT_TEXT =
  /not logged in|please run \/login|run `?(claude|codex) (auth )?login|invalid api key|oauth token (has )?expired|token (has )?expired|token_expired|refresh token|reached its time limit|cannot be renewed|401 unauthorized|authentication_error|unauthorized|log ?in again|sign ?in again/i
const LIMIT_TEXT = /usage limit|limit reached|hit your (usage )?limit|quota exceeded|exceeded your (current )?quota/i

/** When the plan's limit lifts, in the CLI's own words: "3pm", "in 2 hours 3 minutes", or a time from an epoch it printed. */
function resetsAt(text: string): string | null {
  const epoch = /limit reached\|(\d{9,13})/i.exec(text)
  if (epoch) {
    const n = Number(epoch[1])
    return new Date(n < 1e12 ? n * 1000 : n).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  }
  const words = /(?:resets?|try again)\s+((?:at|in|on)\s+)?([^.·∙|\n(]+)/i.exec(text)
  if (!words) return null
  const when = words[2]!.trim()
  return when ? `${words[1]?.trim() === 'in' ? 'in ' : 'at '}${when}`.replace(/^at at /, 'at ') : null
}

/**
 * A plain message for the failures a writer can fix, with the one step that
 * fixes each, in place of the CLI's own text (which can name the wrong fix
 * for an app opened from the Dock). Null for anything else.
 */
export function cliTrouble(program: 'claude' | 'codex', text: string): ModelError | null {
  if (SIGNED_OUT_TEXT.test(text)) {
    return new ModelError(`Sign in to ${program === 'claude' ? 'Claude' : 'Codex'} again: run \`${LOGIN[program]}\` in a terminal, then Read again.`, SIGNED_OUT)
  }
  if (LIMIT_TEXT.test(text)) {
    const when = resetsAt(text)
    return new ModelError(`Your ${VENDOR[program]} plan's usage limit is reached${when ? `; it resets ${when}` : ''}. Read again once it does.`, USAGE_LIMIT)
  }
  return null
}

/** The short label the reader pill shows for a failed read. */
export function failureLabel(e: unknown): string {
  if (e instanceof ModelError && e.code === SIGNED_OUT) return 'Sign in again'
  if (e instanceof ModelError && e.code === USAGE_LIMIT) return 'Limit reached'
  return 'Read failed'
}

/** Where a CLI stands before Stet asks it to read: installed or not, and signed in or not. */
export interface CliLogin {
  /** The version it reports, or null when it is not installed. */
  version: string | null
  /** Null when this version cannot say (too old for its status command). */
  signedIn: boolean | null
  /** When a stored claude.ai login ends (`claude auth status`, 2.1.318 and later), else null. */
  expiresAt: string | null
}

/** The command that signs each CLI in, run once in a terminal. */
export const LOGIN_COMMAND = LOGIN

/**
 * `claude auth status` and `codex login status` exit 0 when signed in and 1
 * when not, without a model call, so this is free to run on every launch.
 * Claude's prints JSON with `loginExpiresAt`.
 */
export async function checkLogin(runner: CommandRunner, program: 'claude' | 'codex'): Promise<CliLogin> {
  const version = await runner.detect(program)
  if (version === null) return { version, signedIn: null, expiresAt: null }
  const res = await runner.run({ program, args: program === 'claude' ? ['auth', 'status'] : ['login', 'status'] })
  return { version, ...parseLoginStatus(res) }
}

/** How far ahead of a login's end Stet starts warning. Claude's own warning starts at ten days, too early to be news. */
export const LOGIN_WARN_DAYS = 3

/**
 * What to tell the writer about a login before a read fails on it: signed
 * out already, or a Claude login ending within `LOGIN_WARN_DAYS`, with the
 * one command that renews it. Null when there is nothing to say.
 */
export function loginWarning(program: 'claude' | 'codex', login: CliLogin, now: Date): string | null {
  const name = program === 'claude' ? 'Claude Code' : 'Codex'
  const fix = `Run \`${LOGIN[program]}\` in a terminal`
  if (login.signedIn === false) return `You're signed out of ${name}, so Stet can't read. ${fix} to sign back in.`
  if (!login.expiresAt) return null
  const ends = new Date(login.expiresAt)
  if (Number.isNaN(ends.getTime())) return null
  // Whole calendar days in the writer's own time zone, so "tomorrow" means tomorrow.
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((day(ends) - day(now)) / 86_400_000)
  if (ends <= now || days > LOGIN_WARN_DAYS) return null
  const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
  return `Your ${name} login ends ${when}. ${fix} to renew it before a read fails.`
}

export function parseLoginStatus(res: CommandResult): Pick<CliLogin, 'signedIn' | 'expiresAt'> {
  const said = `${res.stdout}\n${res.stderr}`
  // A version from before the status command: it can still read, it just cannot say.
  if (res.code !== 0 && /unknown (command|option|argument)|unrecognized|unexpected argument|no such command/i.test(said)) return { signedIn: null, expiresAt: null }
  let expiresAt: string | null = null
  try {
    const status = JSON.parse(res.stdout) as { loginExpiresAt?: unknown }
    if (typeof status.loginExpiresAt === 'string') expiresAt = status.loginExpiresAt
  } catch {
    /* codex prints a line of text */
  }
  return { signedIn: res.code === 0, expiresAt }
}

/** A non-zero exit: a fixable failure in plain words, else the CLI's own. */
export function exitError(program: 'claude' | 'codex', res: CommandResult): ModelError {
  const said = `${res.stderr}\n${res.stdout}`.trim()
  return cliTrouble(program, said) ?? new ModelError(`${program} exited ${res.code}: ${res.stderr.trim().slice(0, 500)}`, 'cli_exit', res.code)
}

export function parseClaudeResult(res: CommandResult): unknown {
  let out: ClaudeResult
  try {
    out = JSON.parse(res.stdout.trim()) as ClaudeResult
  } catch {
    if (res.code !== 0) throw exitError('claude', res)
    throw new ModelError(`claude returned something other than JSON: ${res.stdout.slice(0, 200)}`, 'invalid_json')
  }
  if (out.is_error || (out.subtype && out.subtype !== 'success')) {
    const detail = typeof out.result === 'string' ? out.result : ''
    throw cliTrouble('claude', detail) ?? new ModelError(detail || `claude run ended with ${out.subtype ?? 'an error'}`, out.subtype ?? 'cli_error')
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
  if (res.code !== 0) throw exitError('codex', res)
  const text = (res.files['out.json'] ?? res.stdout).trim()
  try {
    return JSON.parse(text)
  } catch {
    throw new ModelError(`codex returned something other than JSON: ${text.slice(0, 200)}`, 'invalid_json')
  }
}
