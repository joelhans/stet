import { isProviderId, providerPreset, type ProviderId, type ResearchSources } from '@stet/ai'
import { platform } from '../platform/index.js'

export interface Settings {
  provider: ProviderId
  baseURL: string
  model: string
  /** House guidance the reader judges by: a style guide, a brand-feel rubric. Null when there is none. */
  guide: HouseGuide | null
  /** Where a lookup may read: folders the writer picked, GitHub repos Stet clones itself, and MCP servers from their own Claude Code setup. Names and paths only, never credentials. */
  research: ResearchSources
  /** Light, dark, or whichever the system is set to (`lib/theme.ts`). */
  theme: Theme
  /** How the draft is set. The interface stays Manrope. */
  draftFont: DraftFont
}

export const THEMES = ['light', 'dark', 'system'] as const
export type Theme = (typeof THEMES)[number]

/** One of the bundled or system faces, or a font installed on this computer by name (`custom`), at `size` pixels, in a column `width` wide. */
export interface DraftFont {
  face: DraftFace
  custom: string
  size: number
  width: LineWidth
}

/** The draft column's longest line, in characters. */
export const LINE_WIDTHS = [
  { id: 'narrow', label: 'Narrow', ch: 60 },
  { id: 'medium', label: 'Medium', ch: 72 },
  { id: 'wide', label: 'Wide', ch: 90 },
] as const
export type LineWidth = (typeof LINE_WIDTHS)[number]['id']
export const lineWidthCh = (w: LineWidth) => LINE_WIDTHS.find((l) => l.id === w)!.ch

export const DRAFT_FACES = [
  { id: 'duo', label: 'iA Writer Duo', hint: 'The default: a writing face between mono and proportional.' },
  { id: 'manrope', label: 'Manrope', hint: 'The interface face: a plain sans.' },
  { id: 'serif', label: 'Serif', hint: "Your system's book face, such as New York or Georgia." },
  { id: 'mono', label: 'Monospace', hint: "Your system's code face, such as SF Mono or Consolas." },
  { id: 'custom', label: 'A font on this computer', hint: 'Any font you have installed, by name.' },
] as const
export type DraftFace = (typeof DRAFT_FACES)[number]['id']
export const DRAFT_SIZE = { min: 13, max: 24, default: 16 }

const STACKS: Record<Exclude<DraftFace, 'custom'>, string> = {
  duo: "'iA Writer Duo', 'SF Mono', Menlo, Consolas, monospace",
  manrope: "'Manrope', ui-sans-serif, system-ui, sans-serif",
  serif: "ui-serif, 'New York', 'Iowan Old Style', Charter, Georgia, serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
}

/** The CSS font-family for the draft; a custom name falls back to the default face when it is not installed. */
export function draftFontFamily(f: DraftFont): string {
  const name = f.custom.replace(/["\\]/g, '').trim()
  return f.face === 'custom' ? (name ? `"${name}", ${STACKS.duo}` : STACKS.duo) : STACKS[f.face]
}

const DEFAULT_FONT: DraftFont = { face: 'duo', custom: '', size: DRAFT_SIZE.default, width: 'medium' }

function readFont(saved: Partial<DraftFont> | undefined): DraftFont {
  if (!saved) return DEFAULT_FONT
  const face = DRAFT_FACES.some((f) => f.id === saved.face) ? saved.face! : DEFAULT_FONT.face
  const size = typeof saved.size === 'number' ? Math.min(DRAFT_SIZE.max, Math.max(DRAFT_SIZE.min, Math.round(saved.size))) : DEFAULT_FONT.size
  const width = LINE_WIDTHS.some((l) => l.id === saved.width) ? saved.width! : DEFAULT_FONT.width
  return { face, custom: typeof saved.custom === 'string' ? saved.custom : '', size, width }
}

/**
 * A guide is a file the writer picked. On desktop its text is read again
 * from `path` before each run, so edits to the guide show up; the browser
 * build has no paths and keeps the text it read when the file was picked.
 */
export interface HouseGuide {
  path: string | null
  name: string
  text: string
}

function fromPreset(id: ProviderId): Settings {
  const p = providerPreset(id)
  return { provider: id, baseURL: p.baseURL, model: p.defaultModel, guide: null, research: { folders: [], repos: [], mcpServers: [] }, theme: 'light', draftFont: DEFAULT_FONT }
}

/**
 * The desktop app defaults to the Claude Code login the writer already has;
 * no key, no bill. The browser dev build cannot spawn a process, so it starts
 * on the first HTTP provider instead.
 */
const DEFAULTS: Settings = fromPreset(platform.commands ? 'claude-cli' : 'ngrok')

export async function loadSettings(): Promise<Settings> {
  const raw = await platform.store.get('settings')
  if (!raw) return DEFAULTS
  try {
    const saved = JSON.parse(raw) as Partial<Settings>
    // A provider this build no longer knows (or a CLI one on a platform that
    // cannot spawn processes) falls back to the default rather than a dead config.
    const provider = isProviderId(saved.provider) ? saved.provider : DEFAULTS.provider
    if (providerPreset(provider).kind === 'cli' && !platform.commands) return DEFAULTS
    const guide = saved.guide && typeof saved.guide.text === 'string' ? saved.guide : null
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [])
    const research = { folders: strings(saved.research?.folders), repos: strings(saved.research?.repos), mcpServers: strings(saved.research?.mcpServers) }
    return { ...DEFAULTS, ...saved, provider, guide, research, theme: THEMES.includes(saved.theme!) ? saved.theme! : 'light', draftFont: readFont(saved.draftFont) }
  } catch {
    return DEFAULTS
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  await platform.store.set('settings', JSON.stringify(s))
}

/** Keys are per provider so switching back and forth does not lose them. */
export const loadKey = (provider: ProviderId) => platform.secrets.get(`key:${provider}`)
export const saveKey = (provider: ProviderId, key: string) =>
  key ? platform.secrets.set(`key:${provider}`, key) : platform.secrets.delete(`key:${provider}`)

/** The guide's text as it is now: from its file on desktop, else as saved. */
export async function readGuide(guide: HouseGuide | null): Promise<string> {
  if (!guide) return ''
  if (guide.path && platform.files) {
    try {
      return await platform.files.read(guide.path)
    } catch (e) {
      console.error('house guide unreadable', e)
    }
  }
  return guide.text
}
