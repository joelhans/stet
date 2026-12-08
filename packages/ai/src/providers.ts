/**
 * Where inference comes from: a CLI the writer installed and logged into, so
 * the subscription stays inside the vendor's own tool and this app never
 * holds a token.
 */
export type ProviderId = 'claude-cli' | 'codex-cli'

export interface ProviderPreset {
  id: ProviderId
  label: string
  defaultModel: string
  /** Shown under the provider name. */
  hint: string
  /** How to install the CLI. */
  helpURL: string
  /** The program Stet runs. */
  program: 'claude' | 'codex'
  /** Placeholder for the model field. */
  modelHint: string
}

export const PROVIDERS: ProviderPreset[] = [
  {
    id: 'claude-cli',
    label: 'Claude Code login',
    defaultModel: 'sonnet',
    hint: 'Runs the claude command you already log into. Uses your Pro or Max plan; no key, no bill.',
    helpURL: 'https://code.claude.com/docs/en/overview',
    program: 'claude',
    modelHint: 'haiku, sonnet, opus, or a full model name',
  },
  {
    id: 'codex-cli',
    label: 'Codex login',
    defaultModel: '',
    hint: 'Runs the codex command you already log into. Uses your ChatGPT plan; no key, no bill.',
    helpURL: 'https://developers.openai.com/codex/cli',
    program: 'codex',
    modelHint: 'leave empty for the Codex default',
  },
]

export function providerPreset(id: ProviderId): ProviderPreset {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]!
}

export const isProviderId = (id: unknown): id is ProviderId => PROVIDERS.some((p) => p.id === id)
