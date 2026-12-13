import { describe, expect, it } from 'vitest'
import type { CommandRunner } from '@stet/core'
import type { ModelClient } from './client.js'
import { nextDiscussionTurn } from './discuss.js'
import { recordingClient, recordingRunner, type RecordedCall } from './record.js'

const DOC = 'Tunnels drop. Nobody knows why, and the docs do not say.'

describe('recordingClient', () => {
  it('keeps the request and the output as the model gave it, before the harness drops anything', async () => {
    const raw = { reply: 'The second sentence promises a reason.', lookup: 'Why do tunnels drop?' }
    const calls: RecordedCall[] = []
    const client = recordingClient({ generateJson: async () => raw }, () => (c) => calls.push(c))
    // No lookup can run, so the harness drops the suggestion from what the app sees.
    const msg = await nextDiscussionTurn(client, { transcript: [{ role: 'writer', text: 'Is the opening clear?' }], doc: DOC, brief: null, note: null })
    expect(msg).toEqual({ role: 'reader', text: 'The second sentence promises a reason.' })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.kind).toBe('discussion_reply')
    expect(calls[0]!.response).toEqual(raw)
    const request = calls[0]!.request as { instructions: string; input: { content: string }[]; schema: string }
    expect(request.schema).toBe('discussion_reply')
    expect(request.input.map((m) => m.content).join('\n')).toContain('Is the opening clear?')
    expect(request.instructions.length).toBeGreaterThan(100)
  })

  it('records a cancelled call as aborted and still throws', async () => {
    const controller = new AbortController()
    const inner: ModelClient = {
      generateJson: async () => {
        controller.abort()
        throw new Error('cancelled')
      },
    }
    const calls: RecordedCall[] = []
    const client = recordingClient(inner, () => (c) => calls.push(c))
    await expect(client.generateJson({ instructions: 'x', input: [], schema: { name: 'notes', schema: {} }, signal: controller.signal })).rejects.toThrow('cancelled')
    expect(calls[0]).toMatchObject({ kind: 'notes', error: 'cancelled', aborted: true })
  })

  it('records nothing while nothing is recording', async () => {
    let started = 0
    const client = recordingClient({ generateJson: async () => ({ ok: true }) }, () => void started++)
    expect(await client.generateJson({ instructions: 'x', input: [], schema: { name: 'notes', schema: {} } })).toEqual({ ok: true })
    expect(started).toBe(1)
  })
})

describe('recordingRunner', () => {
  it('records the program, its arguments and input, and what it printed', async () => {
    const result = { code: 0, stdout: '{"type":"result"}', stderr: '', files: {} }
    const inner: CommandRunner = { run: async () => result, detect: async () => '1.0' }
    const calls: RecordedCall[] = []
    const runner = recordingRunner(inner, () => (c) => calls.push(c))
    await runner.run({ program: 'claude', args: ['-p', '--max-turns', '8'], stdin: 'What changed?', cwd: '/tmp' })
    expect(calls[0]).toMatchObject({ kind: 'claude', request: { program: 'claude', args: ['-p', '--max-turns', '8'], stdin: 'What changed?' }, response: result })
  })
})
