/**
 * The one thing the rest of the app asks of a model: instructions and a
 * conversation in, an object matching a JSON schema out.
 *
 * Three things implement it. `createResponsesClient` speaks the OpenAI
 * Responses API over HTTP (ngrok.ai, OpenAI, Ollama…). `createClaudeCliClient`
 * and `createCodexCliClient` shell out to the vendor's own CLI, which is how a
 * Claude or ChatGPT subscription gets used without this app ever holding a
 * token: the user logs into `claude` or `codex` themselves.
 */

export interface JsonSchema {
  name: string
  schema: Record<string, unknown>
}

export interface InputMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface GenerateJsonRequest {
  instructions: string
  input: InputMessage[]
  schema: JsonSchema
  signal?: AbortSignal
}

export interface ModelClient {
  /** Return the parsed JSON output. Throws ModelError. */
  generateJson(req: GenerateJsonRequest): Promise<unknown>
}

export class ModelError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'ModelError'
  }
}
