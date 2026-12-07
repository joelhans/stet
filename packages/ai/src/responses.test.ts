import { describe, expect, it } from 'vitest'
import { createResponsesClient } from './responses.js'
import { ModelError } from './client.js'

function sse(events: object[]): Response {
  const body = events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join('')
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

const config = { baseURL: 'https://gateway.example/v1', apiKey: 'k', model: 'm' }
const schema = { name: 'x', schema: { type: 'object' } }

describe('createResponsesClient', () => {
  it('sends only the fields the ChatGPT-plan route allows and parses the streamed JSON', async () => {
    let sent: { url: string; body: Record<string, unknown>; headers: Record<string, string> } | null = null
    const client = createResponsesClient(config, async (url, init) => {
      sent = { url: String(url), body: JSON.parse(String(init?.body)), headers: init?.headers as Record<string, string> }
      return sse([
        { type: 'response.created' },
        { type: 'response.output_text.delta', delta: '{"a":' },
        { type: 'response.output_text.delta', delta: '1}' },
        { type: 'response.completed' },
      ])
    })
    const out = await client.generateJson({ instructions: 'be brief', input: [{ role: 'user', content: 'hi' }], schema })
    expect(out).toEqual({ a: 1 })
    expect(sent!.url).toBe('https://gateway.example/v1/responses')
    expect(sent!.headers.Authorization).toBe('Bearer k')
    expect(Object.keys(sent!.body).sort()).toEqual(['input', 'instructions', 'model', 'store', 'stream', 'text'])
    expect(sent!.body.store).toBe(false)
    expect(sent!.body.stream).toBe(true)
  })

  it('prefers the done text over accumulated deltas when both arrive', async () => {
    const client = createResponsesClient(config, async () =>
      sse([
        { type: 'response.output_text.delta', delta: '{"a":' },
        { type: 'response.output_text.done', text: '{"a":2}' },
        { type: 'response.completed' },
      ]),
    )
    await expect(client.generateJson({ instructions: '', input: [], schema })).resolves.toEqual({ a: 2 })
  })

  it('surfaces response.failed with its error code', async () => {
    const client = createResponsesClient(config, async () =>
      sse([
        { type: 'response.output_text.delta', delta: '{' },
        { type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } } },
      ]),
    )
    await expect(client.generateJson({ instructions: '', input: [], schema })).rejects.toMatchObject({
      name: 'ModelError',
      code: 'subscription_sharing_usage_limit_exceeded',
    })
  })

  it('rejects a stream that ends without response.completed', async () => {
    const client = createResponsesClient(config, async () => sse([{ type: 'response.output_text.delta', delta: '{}' }]))
    await expect(client.generateJson({ instructions: '', input: [], schema })).rejects.toBeInstanceOf(ModelError)
  })

  it('turns an HTTP error into a ModelError with the body code', async () => {
    const client = createResponsesClient(
      config,
      async () => new Response(JSON.stringify({ error: { code: 'invalid_api_key' } }), { status: 401, statusText: 'Unauthorized' }),
    )
    await expect(client.generateJson({ instructions: '', input: [], schema })).rejects.toMatchObject({ code: 'invalid_api_key', status: 401 })
  })
})
