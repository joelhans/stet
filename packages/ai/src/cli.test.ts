import { describe, expect, it } from 'vitest'
import { createClaudeCliClient, createCodexCliClient, renderInput, type CommandRequest, type CommandRunner } from './cli.js'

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
    const { runner } = fakeRunner(() => ({ code: 1, stdout: '', stderr: 'Not logged in. Run claude login.' }))
    await expect(createClaudeCliClient(runner).generateJson({ instructions: '', input: [], schema })).rejects.toMatchObject({
      code: 'cli_exit',
      message: expect.stringContaining('Not logged in'),
    })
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
    const { runner } = fakeRunner(() => ({ code: 2, stderr: 'not logged in' }))
    await expect(createCodexCliClient(runner).generateJson({ instructions: '', input: [], schema })).rejects.toMatchObject({ code: 'cli_exit' })
  })
})
