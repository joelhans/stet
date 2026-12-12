import { describe, expect, it } from 'vitest'
import { checkLogin, cliTrouble, loginWarning, createClaudeCliClient, createCodexCliClient, failureLabel, renderInput, SIGNED_OUT, USAGE_LIMIT, type CommandRequest, type CommandResult, type CommandRunner } from './cli.js'

const schema = { name: 'notes', schema: { type: 'object', required: ['notes'], properties: { notes: { type: 'array' } } } }

function fakeRunner(reply: (req: CommandRequest) => Partial<{ code: number; stdout: string; stderr: string; files: Record<string, string> }>) {
  const calls: CommandRequest[] = []
  const runner: CommandRunner = {
    async run(req) {
      calls.push(req)
      const r = reply(req)
      return { code: r.code ?? 0, stdout: r.stdout ?? '', stderr: r.stderr ?? '', files: r.files ?? {} }
    },
    async detect() {
      return '1.0.0'
    },
  }
  return { runner, calls }
}

describe('renderInput', () => {
  it('passes a lone user message through untouched', () => {
    expect(renderInput([{ role: 'user', content: 'just this' }])).toBe('just this')
  })
  it('labels a multi-turn transcript so the CLI knows whose turn it is', () => {
    const text = renderInput([
      { role: 'user', content: 'ctx' },
      { role: 'assistant', content: 'q1' },
      { role: 'user', content: 'a1' },
    ])
    expect(text).toContain('Writer:\nctx')
    expect(text).toContain('You:\nq1')
    expect(text.endsWith('Writer:\na1')).toBe(true)
  })
})

describe('createClaudeCliClient', () => {
  it('runs claude in print mode with no tools, no session files, and the schema, then returns structured_output', async () => {
    const { runner, calls } = fakeRunner(() => ({
      stdout: JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'ignored', structured_output: { notes: [1] } }),
    }))
    const out = await createClaudeCliClient(runner, { model: 'haiku' }).generateJson({
      instructions: 'sys',
      input: [{ role: 'user', content: 'doc' }],
      schema,
    })
    expect(out).toEqual({ notes: [1] })
    const req = calls[0]!
    expect(req.program).toBe('claude')
    expect(req.stdin).toBe('doc')
    const a = req.args
    expect(a).toContain('-p')
    expect(a[a.indexOf('--json-schema') + 1]).toBe(JSON.stringify(schema.schema))
    expect(a[a.indexOf('--system-prompt') + 1]).toBe('sys')
    expect(a[a.indexOf('--tools') + 1]).toBe('')
    expect(a).toContain('--no-session-persistence')
    expect(a[a.indexOf('--model') + 1]).toBe('haiku')
    // The system prompt is the only place instructions go; never in the prompt itself.
    expect(req.stdin).not.toContain('sys')
  })

  it('surfaces a failed run by its subtype', async () => {
    const { runner } = fakeRunner(() => ({
      stdout: JSON.stringify({ type: 'result', subtype: 'error_max_structured_output_retries', is_error: true, result: 'could not' }),
    }))
    await expect(createClaudeCliClient(runner).generateJson({ instructions: '', input: [], schema })).rejects.toMatchObject({
      name: 'ModelError',
      code: 'error_max_structured_output_retries',
    })
  })

  it('reports a non-zero exit with stderr when there is no JSON at all', async () => {
    const { runner } = fakeRunner(() => ({ code: 1, stdout: '', stderr: 'error: unknown option --json-schema' }))
    await expect(createClaudeCliClient(runner).generateJson({ instructions: '', input: [], schema })).rejects.toMatchObject({
      code: 'cli_exit',
      message: expect.stringContaining('unknown option'),
    })
  })

  it('names the one step for an ended login or a spent plan, in place of the CLI text', async () => {
    const fails = async (out: Partial<CommandResult>) => {
      const { runner } = fakeRunner(() => out)
      return createClaudeCliClient(runner).generateJson({ instructions: '', input: [], schema }).catch((e: unknown) => e)
    }
    // An ended login says "time limit"; it is a sign-in, not a usage limit.
    const ended = await fails({ code: 1, stderr: 'This login reached its time limit and cannot be renewed. Run claude setup-token.' })
    expect(ended).toMatchObject({ code: SIGNED_OUT, message: 'Sign in to Claude again: run `claude auth login` in a terminal, then Read again.' })
    expect(failureLabel(ended)).toBe('Sign in again')
    // A run that reports the error in its JSON result.
    const spent = await fails({ code: 1, stdout: JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your limit · resets 3pm (America/Phoenix)" }) })
    expect(spent).toMatchObject({ code: USAGE_LIMIT, message: "Your Claude plan's usage limit is reached; it resets at 3pm. Read again once it does." })
    expect(failureLabel(spent)).toBe('Limit reached')
    expect(failureLabel(new Error('boom'))).toBe('Read failed')
  })
})

describe('cliTrouble', () => {
  it('reads Codex in its own words and leaves other failures alone', () => {
    expect(cliTrouble('codex', "You've hit your usage limit. Try again in 2 hours 3 minutes.")?.message).toBe(
      "Your ChatGPT plan's usage limit is reached; it resets in 2 hours 3 minutes. Read again once it does.",
    )
    expect(cliTrouble('codex', 'Not logged in. Please run `codex login`.')?.message).toBe('Sign in to Codex again: run `codex login` in a terminal, then Read again.')
    expect(cliTrouble('codex', 'stream disconnected before completion')).toBeNull()
  })
})

describe('checkLogin', () => {
  const runner = (detect: string | null, res: Partial<CommandResult>): CommandRunner => ({
    detect: async () => detect,
    run: async () => ({ code: 0, stdout: '', stderr: '', files: {}, ...res }),
  })
  it('tells installed from signed in, and reads when a claude login ends', async () => {
    expect(await checkLogin(runner(null, {}), 'claude')).toEqual({ version: null, signedIn: null, expiresAt: null })
    const signedIn = runner('2.1.320 (Claude Code)', { stdout: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', loginExpiresAt: '2026-12-20T10:00:00.000Z' }) })
    expect(await checkLogin(signedIn, 'claude')).toEqual({ version: '2.1.320 (Claude Code)', signedIn: true, expiresAt: '2026-12-20T10:00:00.000Z' })
    expect(await checkLogin(runner('codex-cli 0.80.0', { code: 1, stderr: 'Not logged in' }), 'codex')).toMatchObject({ signedIn: false })
    // A version from before the status command can still read; Stet just cannot tell.
    expect(await checkLogin(runner('1.0.0', { code: 1, stderr: "error: unknown command 'auth'" }), 'claude')).toMatchObject({ signedIn: null })
  })
})

describe('loginWarning', () => {
  // 3pm local on Dec 12; the day counts are calendar days in the writer's time zone, not 24-hour blocks.
  const now = new Date(2026, 11, 12, 15, 0)
  const at = (d: number, h: number) => ({ version: '2.1.320', signedIn: true, expiresAt: new Date(2026, 11, d, h).toISOString() })
  it('warns within three calendar days of a claude login ending, naming the day and the command', () => {
    expect(loginWarning('claude', at(12, 23), now)).toBe('Your Claude Code login ends today. Run `claude auth login` in a terminal to renew it before a read fails.')
    // Under 24 hours away but past midnight: tomorrow, not today.
    expect(loginWarning('claude', at(13, 9), now)).toMatch(/ends tomorrow\./)
    expect(loginWarning('claude', at(15, 9), now)).toMatch(/ends in 3 days\./)
    expect(loginWarning('claude', at(16, 9), now)).toBeNull()
    // Already past: the read itself says Sign in again, and `claude auth status` reports signed out.
    expect(loginWarning('claude', at(12, 9), now)).toBeNull()
  })
  it('says a signed-out CLI cannot read, and stays quiet when it cannot tell', () => {
    expect(loginWarning('codex', { version: '0.80.0', signedIn: false, expiresAt: null }, now)).toBe(
      "You're signed out of Codex, so Stet can't read. Run `codex login` in a terminal to sign back in.",
    )
    expect(loginWarning('codex', { version: '0.80.0', signedIn: true, expiresAt: null }, now)).toBeNull()
    expect(loginWarning('claude', { version: '1.0.0', signedIn: null, expiresAt: null }, now)).toBeNull()
  })
})

describe('createCodexCliClient', () => {
  it('runs codex exec read-only in the temp dir with the schema file and reads the last message file', async () => {
    const { runner, calls } = fakeRunner(() => ({ stdout: 'banner noise', files: { 'out.json': '{"notes":[]}' } }))
    const out = await createCodexCliClient(runner).generateJson({
      instructions: 'sys',
      input: [{ role: 'user', content: 'doc' }],
      schema,
    })
    expect(out).toEqual({ notes: [] })
    const req = calls[0]!
    expect(req.program).toBe('codex')
    expect(req.args.slice(0, 2)).toEqual(['exec', '--ephemeral'])
    expect(req.args).toContain('--skip-git-repo-check')
    expect(req.args[req.args.indexOf('--sandbox') + 1]).toBe('read-only')
    expect(req.args[req.args.indexOf('-C') + 1]).toBe('{dir}')
    expect(req.args[req.args.indexOf('--output-schema') + 1]).toBe('{dir}/schema.json')
    expect(req.args.at(-1)).toBe('-')
    expect(req.files).toEqual({ 'schema.json': JSON.stringify(schema.schema) })
    expect(req.readFiles).toEqual(['out.json'])
    // codex has no system-prompt flag, so instructions ride in the prompt.
    expect(req.stdin).toContain('sys')
    expect(req.stdin).toContain('doc')
  })

  it('falls back to stdout when the last-message file is missing', async () => {
    const { runner } = fakeRunner(() => ({ stdout: '{"notes":[2]}\n' }))
    await expect(createCodexCliClient(runner).generateJson({ instructions: '', input: [], schema })).resolves.toEqual({ notes: [2] })
  })

  it('reports a non-zero exit', async () => {
    const { runner } = fakeRunner(() => ({ code: 2, stderr: 'stream disconnected before completion' }))
    await expect(createCodexCliClient(runner).generateJson({ instructions: '', input: [], schema })).rejects.toMatchObject({ code: 'cli_exit' })
  })
})
