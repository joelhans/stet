import { describe, expect, it } from 'vitest'
import { emptyBrief } from '@stet/core'
import type { GenerateJsonRequest, ModelClient } from './client.js'
import { reviewBrief } from './brief.js'

const brief = { ...emptyBrief(), purpose: 'Tunnels drop and people blame the wrong thing.', audience: 'Developers.', flow: ['Symptom', 'Causes'] }
const fake = (questions: unknown[]) => {
  const calls: GenerateJsonRequest[] = []
  const client: ModelClient = {
    async generateJson(req) {
      calls.push(req)
      return { questions }
    },
  }
  return { client, calls }
}

describe('reviewBrief', () => {
  it('keeps one question per filled part and drops wording, empty parts and unknown fields', async () => {
    const { client, calls } = fake([
      { field: 'audience', question: 'Developers who already run the agent, or people evaluating it?' },
      { field: 'audience', question: 'A second question about the audience?' },
      { field: 'purpose', question: 'Try "Most tunnel drops are the agent, not the tunnel itself." instead?' },
      { field: 'promise', question: 'What should they walk away with?' },
      { field: 'title', question: 'What is the title?' },
      { field: 'flow', question: 'Where do they learn what to check first?' },
    ])
    const questions = await reviewBrief(client, { brief, doc: 'Tunnels drop.' })
    expect(questions).toEqual([
      { field: 'audience', text: 'Developers who already run the agent, or people evaluating it?' },
      { field: 'flow', text: 'Where do they learn what to check first?' },
    ])
    expect(calls[0]!.input[0]!.content).toContain('Audience: Developers.')
    expect(calls[0]!.input[0]!.content).toContain('## Draft\nTunnels drop.')
  })

  it('keeps a question that quotes the brief itself', async () => {
    const { client } = fake([{ field: 'purpose', question: 'You wrote "Tunnels drop and people blame the wrong thing." Blame what instead?' }])
    expect(await reviewBrief(client, { brief, doc: '' })).toHaveLength(1)
  })
})
