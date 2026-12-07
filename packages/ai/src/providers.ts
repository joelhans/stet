/**
 * Where inference can come from.
 *
 * `cli` providers are the main path: they run a binary the user installed and
 * logged into, so the subscription stays inside the vendor's own tool and this
 * app never holds a token. `http` providers serve the OpenAI Responses API and
 * take a key, for writers without a Claude or ChatGPT plan (and for the
 * browser dev build, which has no process to spawn).
 */
export type ProviderId = 'claude-cli' | 'codex-cli' | 'ngrok' | 'openai' | 'custom'

export interface ProviderPreset {
  id: ProviderId
  kind: 'http' | 'cli'
  label: string
  baseURL: string
  defaultModel: string
  /** Shown under the provider name. */
  hint: string
  /** Where to get a key, or how to install the CLI. */
  helpURL: string
  /** Program name for `cli` providers. */
  program?: string
  /** Placeholder for the model field. */
  modelHint: string
}

export const PROVIDERS: ProviderPreset[] = [
  {
    id: 'claude-cli',
    kind: 'cli',
    label: 'Claude Code login',
    baseURL: '',
    defaultModel: 'sonnet',
    hint: 'Runs the claude command you already log into. Uses your Pro or Max plan; no key, no bill.',
    helpURL: 'https://code.claude.com/docs/en/overview',
    program: 'claude',
    modelHint: 'haiku, sonnet, opus, or a full model name',
  },
  {
    id: 'codex-cli',
    kind: 'cli',
    label: 'Codex login',
    baseURL: '',
    defaultModel: '',
    hint: 'Runs the codex command you already log into. Uses your ChatGPT plan; no key, no bill.',
    helpURL: 'https://developers.openai.com/codex/cli',
    program: 'codex',
    modelHint: 'leave empty for the Codex default',
  },
  {
    id: 'ngrok',
    kind: 'http',
    label: 'ngrok.ai',
    baseURL: 'https://gateway.ngrok.ai/v1',
    defaultModel: 'anthropic:claude-sonnet-4-6',
    hint: 'Access key (ng-…). One key that routes to OpenAI, Anthropic, Google, or models you run yourself.',
    helpURL: 'https://app.ngrok.ai',
    modelHint: 'anthropic:claude-sonnet-4-6, openai:gpt-4.1, my-ollama:llama3.2…',
  },
  {
    id: 'openai',
    kind: 'http',
    label: 'OpenAI API key',
    baseURL: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    hint: 'API key (sk-…). Billed to your OpenAI account.',
    helpURL: 'https://platform.openai.com/api-keys',
    modelHint: 'gpt-4.1, gpt-4.1-mini…',
  },
  {
    id: 'custom',
    kind: 'http',
    label: 'Custom endpoint',
    baseURL: 'http://localhost:11434/v1',
    defaultModel: '',
    hint: 'Any server with an OpenAI-compatible /v1/responses endpoint.',
    helpURL: '',
    modelHint: '',
  },
]

export function providerPreset(id: ProviderId): ProviderPreset {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]!
}

export const isProviderId = (id: unknown): id is ProviderId => PROVIDERS.some((p) => p.id === id)
