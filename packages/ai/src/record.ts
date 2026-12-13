/**
 * Recording a session's model calls, so a session worked in the app can be
 * replayed against changed prompts later. Every read, reply, rescore,
 * revisit, comparison, plan and feedback split goes through
 * `ModelClient.generateJson`, so one wrapper sees them all; a lookup runs the
 * `claude` CLI itself, so its runner is wrapped the same way.
 *
 * What comes back is the model's output before the harness filters it
 * (`rejectRewrites`, unanchored passages, the note budget). Those filters are
 * pure, so a replay can run them again on the recorded output to see what
 * they dropped.
 */
import type { CommandRequest, CommandRunner } from '@stet/core'
import type { ModelClient } from './client.js'

/** One call as it went: what made it, what was asked, what came back or went wrong, and how long it took. */
export interface RecordedCall {
  /** The schema's name for a model call (`impression`, `notes`, `point_turn`…), the program for a command. */
  kind: string
  request: unknown
  response?: unknown
  error?: string
  /** The writer or a newer turn cancelled it. */
  aborted?: boolean
  ms: number
}

/**
 * Called as a call starts; returns where to send it once it ends, or nothing
 * when nothing is recording. Starting is when the app notes the draft the
 * call reads.
 */
export type CallRecorder = () => ((call: RecordedCall) => void) | undefined

export function recordingClient(inner: ModelClient, begin: CallRecorder): ModelClient {
  return {
    async generateJson(req) {
      const end = begin()
      if (!end) return inner.generateJson(req)
      const request = { instructions: req.instructions, input: req.input, schema: req.schema.name }
      return timed(end, req.schema.name, request, req.signal, () => inner.generateJson(req))
    },
  }
}

/** Records every command run through it, with its arguments, input, and output. */
export function recordingRunner(inner: CommandRunner, begin: CallRecorder): CommandRunner {
  return {
    detect: (program) => inner.detect(program),
    async run(req, signal) {
      const end = begin()
      if (!end) return inner.run(req, signal)
      const request: Partial<CommandRequest> = { program: req.program, args: req.args, ...(req.stdin ? { stdin: req.stdin } : {}) }
      return timed(end, req.program, request, signal, () => inner.run(req, signal))
    },
  }
}

async function timed<T>(end: (call: RecordedCall) => void, kind: string, request: unknown, signal: { aborted: boolean } | undefined, run: () => Promise<T>): Promise<T> {
  const start = Date.now()
  try {
    const response = await run()
    end({ kind, request, response, ms: Date.now() - start })
    return response
  } catch (e) {
    end({ kind, request, error: e instanceof Error ? e.message : String(e), ...(signal?.aborted ? { aborted: true } : {}), ms: Date.now() - start })
    throw e
  }
}
