/**
 * Minimal client for the OpenAI Responses API, streaming, JSON-schema output.
 *
 * One wire format reaches every provider we care about:
 *   - ngrok.ai            https://gateway.ngrok.ai/v1   (credits, BYO keys, Ollama, Anthropic…)
 *   - OpenAI              https://api.openai.com/v1     (API key, or a Sign in with ChatGPT token)
 *   - anything else OpenAI-compatible that serves /v1/responses
 *
 * The request shape is deliberately the intersection the ChatGPT-plan route
 * accepts: `instructions`, `input[]`, `store:false`, `stream:true`, `text.format`.
 * No temperature, no max_output_tokens, no metadata. Don't add them.
 */

import { ModelError, type GenerateJsonRequest, type ModelClient } from './client.js'

export interface ProviderConfig {
  baseURL: string
  apiKey: string
  model: string
  /** Extra headers, e.g. ext_agent_host_id for ChatGPT-plan requests. */
  headers?: Record<string, string>
}

export function createResponsesClient(config: ProviderConfig, fetchImpl: typeof fetch = fetch): ModelClient {
  return {
    async generateJson(req: GenerateJsonRequest) {
      const res = await fetchImpl(`${config.baseURL.replace(/\/$/, '')}/responses`, {
        method: 'POST',
        signal: req.signal,
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          ...config.headers,
        },
        body: JSON.stringify({
          model: config.model,
          instructions: req.instructions,
          input: req.input,
          store: false,
          stream: true,
          text: { format: { type: 'json_schema', name: req.schema.name, schema: req.schema.schema, strict: true } },
        }),
      })

      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new ModelError(`${res.status} ${res.statusText}: ${text.slice(0, 500)}`, errorCode(text) ?? 'http_error', res.status)
      }
      if (!res.body) throw new ModelError('Empty response body', 'empty_body')

      const text = await readStream(res.body, req.signal)
      try {
        return JSON.parse(text)
      } catch {
        throw new ModelError(`Model returned invalid JSON: ${text.slice(0, 200)}`, 'invalid_json')
      }
    },
  }
}

function errorCode(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { error?: { code?: string } }
    return parsed.error?.code ?? null
  } catch {
    return null
  }
}

/** Consume SSE events until `response.completed`; return the concatenated output text. */
async function readStream(body: ReadableStream<Uint8Array>, signal?: AbortSignal): Promise<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let output = ''
  let completed = false
  let finalText: string | null = null

  for (;;) {
    const { done, value } = await reader.read()
    if (signal?.aborted) throw new ModelError('Aborted', 'aborted')
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let sep = buffer.indexOf('\n\n')
    while (sep !== -1) {
      const frame = buffer.slice(0, sep)
      buffer = buffer.slice(sep + 2)
      sep = buffer.indexOf('\n\n')

      const data = frame
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('\n')
      if (!data || data === '[DONE]') continue

      let event: StreamEvent
      try {
        event = JSON.parse(data) as StreamEvent
      } catch {
        continue
      }
      switch (event.type) {
        case 'response.output_text.delta':
          output += event.delta ?? ''
          break
        case 'response.output_text.done':
          finalText = event.text ?? null
          break
        case 'response.completed':
          completed = true
          break
        case 'response.failed':
        case 'response.incomplete': {
          const err = event.response?.error
          throw new ModelError(err?.message ?? `Response ${event.type}`, err?.code ?? event.type)
        }
        case 'error':
          throw new ModelError(event.message ?? 'Stream error', event.code ?? 'stream_error')
      }
    }
  }
  if (!completed) throw new ModelError('Stream ended without response.completed', 'incomplete_stream')
  return finalText ?? output
}

interface StreamEvent {
  type: string
  delta?: string
  text?: string
  message?: string
  code?: string
  response?: { error?: { code?: string; message?: string } }
}
