import { isProviderId, providerPreset, type ProviderId, type ResearchSources } from '@stet/ai'
import { platform } from '../platform/index.js'
import { readQuartet, type Quartet } from './quartet.js'
import { READERS, type ReaderName } from '@stet/core'
import type { SyncSetup } from '@stet/sync'

export interface Settings {
  provider: ProviderId
  model: string
  /** House guidance the reader judges by: a style guide, a brand-feel rubric. Null when there is none. */
  guide: HouseGuide | null
  /** Where a lookup may read: folders the writer picked, GitHub repos Stet clones itself, and MCP servers from their own Claude Code setup. Names and paths only, never credentials. */
  research: ResearchSources
  /** Light, dark, or whichever the system is set to (`lib/theme.ts`). */
  theme: Theme
  palette: Palette
  quartet: Quartet
  dockReader?: ReaderName
  liveMarkdown: boolean
  /** How the draft is set. The interface stays Manrope. */
  draftFont: DraftFont
  /** This machine's Stet Sync server and the writer's sync secret (`lib/sync.ts`); unset when PR files stay on this machine. */
  sync?: SyncSetup
}

export const THEMES = ['light', 'dark', 'system'] as const
export type Theme = (typeof THEMES)[number]
export const PALETTES = ['periwinkle', 'spearmint', 'mulberry', 'butter', 'porcelain', 'midnight'] as const
export type Palette = (typeof PALETTES)[number]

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
  { id: 'manrope', label: 'Manrope', hint: 'The default: the same sans as the interface.' },
  { id: 'duo', label: 'iA Writer Duo', hint: 'A writing face between mono and proportional.' },
  { id: 'serif', label: 'Serif', hint: "Your system's book face, such as New York or Georgia." },
  { id: 'mono', label: 'Monospace', hint: "Your system's code face, such as SF Mono or Consolas." },
  { id: 'custom', label: 'A font on this computer', hint: 'Any font you have installed, by name.' },
] as const
export type DraftFace = (typeof DRAFT_FACES)[number]['id']
export const DRAFT_SIZE = { min: 13, max: 24, default: 18 }

const STACKS: Record<Exclude<DraftFace, 'custom'>, string> = {
  duo: "'iA Writer Duo', 'SF Mono', Menlo, Consolas, monospace",
  manrope: "'Manrope', ui-sans-serif, system-ui, sans-serif",
  serif: "ui-serif, 'New York', 'Iowan Old Style', Charter, Georgia, serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
}

/** The CSS font-family for the draft; a custom name falls back to the default face when it is not installed. */
export function draftFontFamily(f: DraftFont): string {
  const name = f.custom.replace(/["\\]/g, '').trim()
  return f.face === 'custom' ? (name ? `"${name}", ${STACKS.manrope}` : STACKS.manrope) : STACKS[f.face]
}

const DEFAULT_FONT: DraftFont = { face: 'manrope', custom: '', size: DRAFT_SIZE.default, width: 'medium' }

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

// Concurrent launches share one settings migration.
let loading: Promise<Settings> | undefined
export function loadSettings(): Promise<Settings> {
  return loading ??= readSettings().finally(() => { loading = undefined })
}

async function readSettings(): Promise<Settings> {
  const raw = await platform.store.get('settings')
  let saved: Partial<Settings> = {}
  try {
    const parsed = raw && JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) saved = parsed
  } catch {
    // Unreadable settings start with the defaults.
  }
  // A retired provider's model name meant something only to that provider.
  const known = isProviderId(saved.provider)
  const provider = known ? saved.provider! : 'claude-cli'
  const model = known && typeof saved.model === 'string' ? saved.model : providerPreset(provider).defaultModel
  const guide = saved.guide && typeof saved.guide.text === 'string' ? saved.guide : null
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [])
  const research = { folders: strings(saved.research?.folders), repos: strings(saved.research?.repos), mcpServers: strings(saved.research?.mcpServers) }
  const settings: Settings = {
    provider, model, guide, research,
    theme: THEMES.includes(saved.theme!) ? saved.theme! : 'light',
    palette: PALETTES.includes(saved.palette!) ? saved.palette! : 'spearmint',
    draftFont: readFont(saved.draftFont),
    liveMarkdown: typeof saved.liveMarkdown === 'boolean' ? saved.liveMarkdown : true,
    quartet: readQuartet(saved.quartet),
    dockReader: READERS.find(name => name === saved.dockReader),
    ...(saved.sync && typeof saved.sync.url === 'string' && typeof saved.sync.token === 'string' && typeof saved.sync.secret === 'string' ? { sync: saved.sync } : {}),
  }
  // Persist the room even if the writer never opens Settings.
  if (JSON.stringify(settings.quartet) !== JSON.stringify(saved.quartet)) {
    await saveSettings(settings).catch((error) => console.error('Could not save the Witness', error))
  }
  return settings
}

export async function saveSettings(s: Settings): Promise<void> {
  await platform.store.set('settings', JSON.stringify(s))
}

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
