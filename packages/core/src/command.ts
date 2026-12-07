import type { CancelSignal } from './critic.js'

/**
 * A child process the platform runs on the writer's behalf: the vendor AI
 * CLIs, and git/gh for the authoring flow. The platform (Tauri on desktop)
 * owns the process and enforces an allowlist of programs; this is only the
 * shape of a request.
 */
export interface CommandRequest {
  program: string
  /** `{dir}` in an argument is replaced with the run's private temp dir. */
  args: string[]
  stdin?: string
  /** Working directory. Defaults to the run's private temp dir. */
  cwd?: string
  /** Written into the temp dir before the process starts. */
  files?: Record<string, string>
  /** Read back from the temp dir after it exits; missing files are omitted. */
  readFiles?: string[]
}

export interface CommandResult {
  code: number
  stdout: string
  stderr: string
  files: Record<string, string>
}

export interface CommandRunner {
  run(req: CommandRequest, signal?: CancelSignal): Promise<CommandResult>
  /** Version string when the program runs, null when it is not installed. */
  detect(program: string): Promise<string | null>
}

/** Thrown when a command exits non-zero. Carries stderr so the writer sees what git or gh said. */
export class CommandError extends Error {
  constructor(
    public readonly program: string,
    public readonly result: CommandResult,
  ) {
    const detail = (result.stderr || result.stdout).trim().split('\n').slice(-3).join('\n')
    super(`${program} exited ${result.code}${detail ? `: ${detail}` : ''}`)
    this.name = 'CommandError'
  }
}

/** Run and throw on non-zero exit. */
export async function runOrThrow(runner: CommandRunner, req: CommandRequest, signal?: CancelSignal): Promise<CommandResult> {
  const res = await runner.run(req, signal)
  if (res.code !== 0) throw new CommandError(req.program, res)
  return res
}
