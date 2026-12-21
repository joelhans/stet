import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { BookOpenText, Cloud, Cpu, Eye, FileText, Monitor, Moon, Palette, Search, Sun, X, type LucideIcon } from 'lucide-react'
import { decodeSetup, encodeSetup, newSecret, normalizeUrl, toBase64Url, type SyncSetup } from '@stet/sync'
import { checkServer } from './sync.js'
import { listMcpServers, parseRepo, PROVIDERS, providerPreset, type ProviderId, type ResearchSources } from '@stet/ai'
import { DRAFT_FACES, DRAFT_SIZE, draftFontFamily, LINE_WIDTHS, lineWidthCh, PALETTES, type DraftFont, type Settings } from './settings.js'
import { previewTheme } from './theme.js'
import { WitnessPicker } from './Witness.js'
import { platform } from '../platform/index.js'
import { Muted, primary } from './Dialog.js'

export interface SettingsPageProps {
  settings: Settings
  onSave: (settings: Settings) => void
  onClose: () => void
  /** The open file, or null when the draft has never been saved. */
  fileName: string | null
  /** Forget everything Stet keeps about the open file: every draft, pass, note, and conversation. The text and the brief stay. */
  onResetFile: () => void
  /** Whether this file's session is recorded for export; null where nothing can be recorded (the browser build). */
  recording: boolean | null
  /** Takes effect at once, like Reset: it is about this file, not the snapshot Save keeps. */
  onRecording: (on: boolean) => void
  /** Play this file's recording back, or a session file. */
  onReplay: () => void
}

type Category = 'model' | 'guide' | 'research' | 'appearance' | 'witness' | 'sync' | 'file'

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/**
 * Settings fills the window: the categories down the left, the chosen one's
 * settings on the right (on a narrow window the categories run across the
 * top). Every category edits one snapshot, saved together by Save.
 */
export function SettingsPage({ settings, onSave, onClose, fileName, onResetFile, recording, onRecording, onReplay }: SettingsPageProps) {
  const [category, setCategory] = useState<Category>('model')
  const [confirmingReset, setConfirmingReset] = useState(false)
  // The page edits a snapshot and hands it back on Save.
  const [draft, setDraft] = useState<Settings>({ ...settings })
  const preset = providerPreset(draft.provider)
  const claude = draft.provider === 'claude-cli'

  // Show the theme being picked at once; on closing, put back the saved one (the new one, after Save).
  const saved = useRef(settings)
  saved.current = settings
  useEffect(() => previewTheme(draft.theme, draft.palette), [draft.theme, draft.palette])
  useEffect(() => () => previewTheme(saved.current.theme, saved.current.palette), [])

  // Detect each CLI once per opening; `undefined` is "still checking".
  const [detected, setDetected] = useState<Record<string, string | null | undefined>>({})
  useEffect(() => {
    if (!platform.commands) return
    let live = true
    for (const p of PROVIDERS) {
      const program = p.program
      void platform.commands.detect(program).then((v) => {
        if (live) setDetected((d) => ({ ...d, [program]: v }))
      })
    }
    return () => {
      live = false
    }
  }, [])
  const cliStatus = (program: string) => {
    // The browser dev build cannot spawn a process.
    if (!platform.commands) return 'desktop app only'
    const v = detected[program]
    if (v === undefined) return 'checking…'
    return v === null ? `${program} not found on your PATH` : `${program} ${v.split(/\s+/)[0]}`
  }

  function pick(id: ProviderId) {
    const p = providerPreset(id)
    setDraft({ ...draft, provider: id, model: p.defaultModel })
  }

  async function pickGuide() {
    const f = await platform.openFile()
    if (f) setDraft({ ...draft, guide: { path: typeof f.handle === 'string' ? f.handle : null, name: f.name, text: f.text } })
  }

  const { folders, repos, mcpServers } = draft.research
  const sourceCount = folders.length + repos.length + mcpServers.length
  const categories: { id: Category; label: string; icon: LucideIcon; summary: string; caution?: boolean }[] = [
    { id: 'model', label: 'Model', icon: Cpu, summary: [preset.label, draft.model].filter(Boolean).join(' · ') },
    { id: 'guide', label: 'House guide', icon: BookOpenText, summary: draft.guide?.name ?? 'None' },
    {
      id: 'research',
      label: 'Research',
      icon: Search,
      summary: !sourceCount
        ? 'No sources'
        : !claude
          ? 'Needs the Claude Code login'
          : [
              folders.length && plural(folders.length, 'folder'),
              repos.length && plural(repos.length, 'repo'),
              mcpServers.length && plural(mcpServers.length, 'server'),
            ]
              .filter(Boolean)
              .join(' · '),
      caution: sourceCount > 0 && !claude,
    },
    {
      id: 'appearance',
      label: 'Appearance',
      icon: Palette,
      summary: `${paletteLabel(draft.palette)} · ${draft.draftFont.face === 'custom' ? draft.draftFont.custom.trim() || 'Default' : DRAFT_FACES.find((f) => f.id === draft.draftFont.face)!.label} · ${draft.draftFont.size}px`,
    },
    { id: 'witness', label: 'Meet your readers', icon: Eye, summary: draft.quartet.map((reader) => reader.name).join(' · ') },
    { id: 'sync', label: 'Sync', icon: Cloud, summary: draft.sync ? hostOf(draft.sync.url) : 'Off' },
    ...(fileName ? [{ id: 'file' as const, label: 'This file', icon: FileText, summary: fileName }] : []),
  ]

  // Focus the chosen category on opening, so the keyboard starts in the list.
  const tabs = useRef<Record<string, HTMLButtonElement | null>>({})
  useEffect(() => {
    tabs.current.model?.focus()
  }, [])
  // On a narrow window the categories scroll sideways; keep the chosen one in view.
  useEffect(() => {
    void tabs.current[category]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [category])
  function onTabKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const i = categories.findIndex((c) => c.id === category)
    const next = categories[(i + step + categories.length) % categories.length]!.id
    setCategory(next)
    tabs.current[next]?.focus()
  }

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col bg-bg text-[13px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onKeyDown={(e) => {
        // A control that uses Escape itself (the server suggestions) stops it first.
        if (e.key === 'Escape') onClose()
      }}
    >
      <header className="flex items-center gap-2 border-b border-line bg-panel px-3.5 py-2">
        <h2 id="settings-title" className="min-w-0 flex-1 truncate text-[15px]">
          Settings
        </h2>
        <button onClick={onClose}>Cancel</button>
        <button className={primary} onClick={() => onSave(draft)}>
          Save
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <nav aria-label="Settings" className="shrink-0 border-b border-line bg-panel sm:w-60 sm:border-r sm:border-b-0">
          <div className="flex gap-1 overflow-x-auto p-2 sm:flex-col sm:p-3" role="tablist" aria-orientation="vertical" onKeyDown={onTabKey}>
            {categories.map((c) => {
              const on = c.id === category
              const Icon = c.icon
              return (
                <button
                  key={c.id}
                  ref={(el) => {
                    tabs.current[c.id] = el
                  }}
                  role="tab"
                  id={`settings-tab-${c.id}`}
                  aria-selected={on}
                  aria-controls="settings-panel"
                  tabIndex={on ? 0 : -1}
                  onClick={() => setCategory(c.id)}
                  className={`grid shrink-0 grid-cols-[auto_1fr] items-center gap-x-2.5 rounded-lg border-transparent px-2.5 py-1.5 text-left sm:py-2 ${
                    on ? 'bg-accent-soft text-accent-deep' : 'bg-transparent hover:border-transparent hover:bg-wash'
                  }`}
                >
                  <Icon size={15} aria-hidden="true" className={on ? '' : 'text-muted'} />
                  <span className="font-semibold whitespace-nowrap">{c.label}</span>
                  <span className={`col-start-2 hidden truncate text-xs sm:block ${c.caution ? 'text-caution' : on ? 'text-accent-deep/80' : 'text-muted'}`}>
                    {c.summary}
                  </span>
                </button>
              )
            })}
          </div>
        </nav>

        <div id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${category}`} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[640px] px-5 py-6 sm:px-10 sm:py-8">
            {category === 'model' && (
              <Section title="Model">
                <Muted>
                  The model reads and asks. It never writes. Stet runs the Claude Code or Codex login you already have; without one, only the offline checks
                  run.
                </Muted>

                <div className="mb-5 grid gap-1.5" role="radiogroup" aria-label="Provider">
                  {PROVIDERS.map((p) => (
                    <label
                      key={p.id}
                      className={`grid cursor-pointer grid-cols-[auto_1fr_auto] items-baseline gap-x-2.5 rounded-lg border px-3 py-2.5 ${
                        draft.provider === p.id ? 'border-accent bg-accent-soft' : 'border-line bg-panel hover:border-line-strong'
                      }`}
                    >
                      <input type="radio" name="provider" value={p.id} checked={draft.provider === p.id} onChange={() => pick(p.id)} />
                      <span className="font-semibold">{p.label}</span>
                      <span className={`col-start-3 text-xs whitespace-nowrap ${detected[p.program] === null ? 'text-caution' : 'text-muted'}`}>
                        {cliStatus(p.program)}
                      </span>
                      <span className="col-span-2 col-start-2 text-muted">{p.hint}</span>
                    </label>
                  ))}
                </div>

                {detected[preset.program] === null ? (
                  <Muted>
                    Install {preset.program} and log in once from a terminal; Stet runs it for you after that.{' '}
                    <a className="text-accent" href={preset.helpURL} target="_blank" rel="noreferrer">
                      How to install
                    </a>
                  </Muted>
                ) : (
                  <Muted>Each critique is one short {preset.program} run with no tools and no session files. It draws from your plan's usage.</Muted>
                )}

                <label className="field">
                  <span>Model</span>
                  <input
                    type="text"
                    className="col-span-2"
                    value={draft.model}
                    onChange={(e) => setDraft({ ...draft, model: e.currentTarget.value })}
                    spellCheck={false}
                    placeholder={preset.modelHint}
                  />
                </label>
              </Section>
            )}

            {category === 'guide' && (
              <Section title="House guide">
                <Muted>
                  A style guide or a rubric for how your writing should read, in Markdown. The reader judges by it at every depth and names the principle a note
                  rests on.{platform.files ? ' Read from the file again before each read, so edits count.' : ''}
                </Muted>
                <div className="flex items-center gap-2.5 rounded-lg border border-line bg-panel px-3 py-2.5">
                  <FileText size={15} aria-hidden="true" className="shrink-0 text-muted" />
                  <span className="grid min-w-0 flex-1">
                    {draft.guide ? (
                      <>
                        <span className="truncate font-semibold">{draft.guide.name}</span>
                        {draft.guide.path && (
                          <span className="truncate text-xs text-muted" title={draft.guide.path}>
                            {draft.guide.path}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-muted">No house guide</span>
                    )}
                  </span>
                  <button onClick={() => void pickGuide()}>{draft.guide ? 'Change…' : 'Choose…'}</button>
                  {draft.guide && (
                    <button className="border-transparent bg-transparent text-muted hover:border-line" onClick={() => setDraft({ ...draft, guide: null })}>
                      Remove
                    </button>
                  )}
                </div>
              </Section>
            )}

            {category === 'research' && (
              <Section title="Research">
                <ResearchFields
                  sources={draft.research}
                  claude={claude}
                  onChooseClaude={
                    platform.commands
                      ? () => {
                          pick('claude-cli')
                          setCategory('model')
                        }
                      : null
                  }
                  onChange={(research) => setDraft({ ...draft, research })}
                />
              </Section>
            )}

            {category === 'appearance' && (
              <Section title="Appearance">
                <AppearanceFields draft={draft} setDraft={setDraft} />
              </Section>
            )}

            {category === 'witness' && (
              <Section title="Meet your readers">
                <WitnessPicker value={draft.quartet} onChange={(quartet) => setDraft({ ...draft, quartet })} />
                {platform.setDockIcon && (
                  <label className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                    <span><strong>In your Dock</strong><span className="block text-xs text-muted">While Stet is running on this Mac.</span></span>
                    <select value={draft.dockReader ?? ''} onChange={e => setDraft({ ...draft, dockReader: draft.quartet.find(r => r.name === e.target.value)?.name })}>
                      <option value="">Original</option>
                      {draft.quartet.map(r => <option key={r.name} value={r.name}>{r.name} · {r.look}</option>)}
                    </select>
                  </label>
                )}
              </Section>
            )}

            {category === 'sync' && (
              <Section title="Sync">
                <SyncFields sync={draft.sync} saved={JSON.stringify(draft.sync) === JSON.stringify(settings.sync)} onChange={(sync) => setDraft({ ...draft, sync })} />
              </Section>
            )}

            {category === 'file' && fileName && (
              <Section title="This file">
                <div className="mb-3.5 flex items-center gap-2.5 rounded-lg border border-line bg-panel px-3 py-2.5">
                  <FileText size={15} aria-hidden="true" className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{fileName}</span>
                  {!confirmingReset && (
                    <button className="text-warn" onClick={() => setConfirmingReset(true)}>
                      Reset this file…
                    </button>
                  )}
                </div>
                {confirmingReset ? (
                  <div className="grid gap-2 rounded-lg bg-wash px-3 py-2.5" role="alert">
                    <p className="m-0">
                      Forget every draft, pass, note, and conversation Stet keeps for this file? The text as it is now becomes Draft 1. The brief stays.
                    </p>
                    <span className="flex gap-1.5">
                      <button className="text-warn" onClick={onResetFile}>
                        Reset this file
                      </button>
                      <button className="border-transparent bg-transparent text-muted hover:border-line" onClick={() => setConfirmingReset(false)}>
                        Keep
                      </button>
                    </span>
                  </div>
                ) : (
                  <Muted>Start over in the Shape card clears the current draft's passes. This goes back to the beginning: one draft, nothing read.</Muted>
                )}
                {recording !== null && (
                  <label className="mt-4 flex items-start gap-2.5">
                    <input type="checkbox" className="mt-1" checked={recording} onChange={(e) => onRecording(e.target.checked)} />
                    <div className="grid gap-0.5">
                      <span className="font-semibold">Record this session</span>
                      <Muted className="mb-0">
                        Keeps every edit to the draft as you make it (typing, pasting, undoing), what you copy in Stet, and every read and reply with exactly
                        what Stet was sent and what came back, on this computer. File ▸ Export Session… saves it as one file. Nothing is sent anywhere.
                      </Muted>
                    </div>
                  </label>
                )}
                <div className="mt-3 grid gap-0.5 pl-6">
                  <Muted className="mb-1.5">
                    Replay plays the draft back keystroke by keystroke and checks each paste against what the models said. It is evidence of how you wrote, not
                    proof: the log is written on your computer, and it covers only what happened in Stet.
                  </Muted>
                  <span>
                    <button onClick={onReplay}>Replay…</button>
                  </span>
                </div>
              </Section>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-lg">{title}</h3>
      {children}
    </section>
  )
}

/** A group within a category: a small heading over its controls. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5 border-t border-line pt-4 pb-5">
      <h4 className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</h4>
      {children}
    </div>
  )
}

/**
 * Whether a font is installed: text set in it measures differently from its
 * fallback in at least one of two generic families.
 */
function fontInstalled(name: string): boolean {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return true
  const sample = 'mmmmmmmmmmlli1WQ@'
  return ['monospace', 'serif'].some((generic) => {
    ctx.font = `32px ${generic}`
    const fallback = ctx.measureText(sample).width
    ctx.font = `32px "${name.replace(/["\\]/g, '')}", ${generic}`
    return ctx.measureText(sample).width !== fallback
  })
}

/** A row of choices, one per column, each a card like the provider list's. */
function Segments<T extends string>({
  name,
  label,
  value,
  options,
  onChange,
}: {
  name: string
  label: string
  value: T
  options: readonly { id: T; label: string; icon?: LucideIcon; hint?: string; sample?: ReactNode }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const Icon = o.icon
        return (
          <label
            key={o.id}
            className={`relative flex cursor-pointer flex-col items-center gap-0.5 rounded-lg border px-2 py-2.5 text-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
              value === o.id ? 'border-accent bg-accent-soft text-accent-deep' : 'border-line bg-panel hover:border-line-strong'
            }`}
          >
            <input type="radio" className="sr-only" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} />
            {o.sample}
            {Icon && <Icon size={16} aria-hidden="true" className={value === o.id ? '' : 'text-muted'} />}
            <span className="font-semibold">{o.label}</span>
            {o.hint && <span className={`text-xs ${value === o.id ? '' : 'text-muted'}`}>{o.hint}</span>}
          </label>
        )
      })}
    </div>
  )
}

const THEME_OPTIONS = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'Match system', icon: Monitor },
] as const

const paletteLabel = (id: string) => id.charAt(0).toUpperCase() + id.slice(1)

function AppearanceFields({ draft, setDraft }: { draft: Settings; setDraft: (s: Settings) => void }) {
  const font = draft.draftFont
  const onFont = (draftFont: DraftFont) => setDraft({ ...draft, draftFont })
  const custom = font.custom.trim()
  const missing = font.face === 'custom' && custom !== '' && !fontInstalled(custom)
  return (
    <>
      <Muted>
        How Stet looks. The face, size, and line width are the draft&rsquo;s, and the quotes on notes use the face; the rest of Stet stays in Manrope.
      </Muted>

      <Group title="Theme">
        <Segments name="theme" label="Theme" value={draft.theme} options={THEME_OPTIONS} onChange={(theme) => setDraft({ ...draft, theme })} />
      </Group>

      <Group title="Palette">
        <Segments
          name="palette"
          label="Palette"
          value={draft.palette}
          options={PALETTES.map((id) => ({
            id,
            label: paletteLabel(id),
            sample: (
              <span data-palette={id} aria-hidden="true" className="mb-1 flex items-center gap-1 rounded-full border border-line bg-bg px-3 py-1">
                <span className="size-3 rounded-full bg-fg" />
                <span className="size-3 rounded-full bg-accent" />
              </span>
            ),
          }))}
          onChange={(palette) => setDraft({ ...draft, palette })}
        />
      </Group>

      <Group title="Markdown">
        <label className="flex cursor-pointer items-center gap-2 font-semibold">
          <input type="checkbox" checked={draft.liveMarkdown} onChange={(e) => setDraft({ ...draft, liveMarkdown: e.currentTarget.checked })} />
          Live Markdown
        </label>
        <Muted className="mb-0">Turn off to see the Markdown source as you write.</Muted>
      </Group>

      <Group title="Draft font">
        <div className="grid gap-1.5" role="radiogroup" aria-label="Face">
          {DRAFT_FACES.map((f) => (
            <label
              key={f.id}
              className={`grid cursor-pointer grid-cols-[auto_1fr] items-baseline gap-x-2.5 rounded-lg border px-3 py-2.5 ${
                font.face === f.id ? 'border-accent bg-accent-soft' : 'border-line bg-panel hover:border-line-strong'
              }`}
            >
              <input type="radio" name="draft-face" value={f.id} checked={font.face === f.id} onChange={() => onFont({ ...font, face: f.id })} />
              <span className="text-[15px] font-semibold" style={f.id === 'custom' ? undefined : { fontFamily: draftFontFamily({ ...font, face: f.id }) }}>
                {f.label}
              </span>
              <span className="col-start-2 text-muted">{f.hint}</span>
            </label>
          ))}
        </div>

        {font.face === 'custom' && (
          <>
            <label className="field mt-2 mb-0">
              <span>Font name</span>
              <input
                type="text"
                className="col-span-2"
                value={font.custom}
                placeholder="Literata, Charter, IBM Plex Serif…"
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => onFont({ ...font, custom: e.currentTarget.value })}
              />
            </label>
            {missing && <p className="m-0 leading-normal text-caution">{custom} is not installed on this computer, so the draft stays in Manrope.</p>}
          </>
        )}
      </Group>

      <Group title="Size and line width">
        <label className="field mb-1">
          <span>Size</span>
          <input
            type="range"
            className="border-0 bg-transparent px-0"
            min={DRAFT_SIZE.min}
            max={DRAFT_SIZE.max}
            value={font.size}
            onChange={(e) => onFont({ ...font, size: Number(e.currentTarget.value) })}
          />
          <span className="w-12 text-right tabular-nums">{font.size}px</span>
        </label>
        <Segments
          name="line-width"
          label="Line width"
          value={font.width}
          options={LINE_WIDTHS.map((l) => ({ id: l.id, label: l.label, hint: `${l.ch} characters` }))}
          onChange={(width) => onFont({ ...font, width })}
        />
      </Group>

      <div
        className="rounded-lg border border-line bg-panel px-6 py-5 leading-[1.7]"
        style={{ fontFamily: draftFontFamily(font), fontSize: font.size }}
        aria-label="Sample"
      >
        <div style={{ maxWidth: `${lineWidthCh(font.width)}ch` }}>
          <p className="mb-2 text-[1.3em] font-bold">Let it stand</p>
          <p className="m-0">
            Every draft is a conversation with a reader who isn&rsquo;t in the room yet. Each sentence either carries them forward or makes them stop and
            squint, and only you can tell which one you meant.
          </p>
        </div>
      </div>
    </>
  )
}

const baseName = (path: string) =>
  path
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() || path
const box = 'rounded-md border border-line bg-panel px-2 py-1.5'
const quiet = 'border-transparent bg-transparent px-1.5 text-muted hover:border-line'

/** One chosen source: its name, the full path on hover, and a way to take it out. */
function SourceRow({ label, title, onRemove }: { label: string; title?: string; onRemove: () => void }) {
  return (
    <li className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate" title={title}>
        {label}
      </span>
      <button className={quiet} onClick={onRemove} title={`Remove ${label}`} aria-label={`Remove ${label}`}>
        <X size={13} aria-hidden="true" />
      </button>
    </li>
  )
}

/**
 * Where a lookup may read: folders (local clones of repos) and MCP servers the
 * writer already set up in Claude Code. Stet keeps their paths and names only;
 * the servers' logins stay in the writer's own setup.
 */
function ResearchFields({
  sources,
  claude,
  onChooseClaude,
  onChange,
}: {
  sources: ResearchSources
  claude: boolean
  /** Switch to the Claude Code login and show it under Model; null where it cannot run. */
  onChooseClaude: (() => void) | null
  onChange: (s: ResearchSources) => void
}) {
  const [server, setServer] = useState('')
  const [repo, setRepo] = useState('')
  const [repoError, setRepoError] = useState<string | null>(null)
  /** Servers `claude mcp list` found: null until the box is first focused, a string when it could not run. */
  const [found, setFound] = useState<string[] | string | null>(null)
  const [finding, setFinding] = useState(false)
  /** The server box has focus, so its suggestions show; and which one Enter takes. */
  const [suggesting, setSuggesting] = useState(false)
  const [active, setActive] = useState(0)

  async function addFolder() {
    const dir = await platform.pickDirectory()
    if (dir && !sources.folders.includes(dir)) onChange({ ...sources, folders: [...sources.folders, dir] })
  }
  function addRepo() {
    const slug = parseRepo(repo)
    if (!slug) {
      setRepoError('Use owner/repo or a github.com link.')
      return
    }
    if (!sources.repos.includes(slug)) onChange({ ...sources, repos: [...sources.repos, slug] })
    setRepo('')
    setRepoError(null)
  }
  function addServer(name: string) {
    const n = name.trim()
    if (n && !sources.mcpServers.includes(n)) onChange({ ...sources, mcpServers: [...sources.mcpServers, n] })
    setServer('')
    setActive(0)
  }
  /** Asks `claude mcp list` once per dialog, the first time the box is focused; it checks every server, so it takes a few seconds. */
  async function findServers() {
    if (!platform.commands || found !== null || finding) return
    setFinding(true)
    try {
      setFound(await listMcpServers(platform.commands))
    } catch (e) {
      setFound(e instanceof Error ? e.message : String(e))
    } finally {
      setFinding(false)
    }
  }
  const query = server.trim().toLowerCase()
  const matches = Array.isArray(found)
    ? found
        .filter((n) => !sources.mcpServers.includes(n) && n.toLowerCase().includes(query))
        .sort((a, b) => Number(!a.toLowerCase().startsWith(query)) - Number(!b.toLowerCase().startsWith(query)))
    : []
  const highlighted = matches[Math.min(active, matches.length - 1)]

  return (
    <>
      <Muted>
        When a question you ask Stet rests on a fact, Stet looks it up and answers in the same thread with what it found and where. It reads these folders and
        repos (search and read only: no shell, no edits) and calls these MCP servers with your own Claude Code login. It looks things up only in answer to what
        you send: a lookup takes a while and uses much more of your plan than a reply.
      </Muted>
      {!claude && (
        <div className="mb-4 flex items-center gap-2.5 rounded-lg bg-wash px-3 py-2.5 text-caution" role="note">
          <span className="min-w-0 flex-1">Research runs through the Claude Code login. Choose it under Model to look things up.</span>
          {onChooseClaude && (
            <button className="shrink-0" onClick={onChooseClaude}>
              Use Claude Code
            </button>
          )}
        </div>
      )}

      <Group title="Folders">
        {sources.folders.length > 0 && (
          <ul className="grid gap-0.5">
            {sources.folders.map((f) => (
              <SourceRow key={f} label={baseName(f)} title={f} onRemove={() => onChange({ ...sources, folders: sources.folders.filter((x) => x !== f) })} />
            ))}
          </ul>
        )}
        <span className="flex">
          <button onClick={() => void addFolder()} disabled={!platform.files}>
            Add folder…
          </button>
        </span>
        <Muted className="mb-0">Local folders, usually clones of repos. The reader searches and reads them.</Muted>
      </Group>

      <Group title="GitHub repos">
        {sources.repos.length > 0 && (
          <ul className="grid gap-0.5">
            {sources.repos.map((r) => (
              <SourceRow key={r} label={r} onRemove={() => onChange({ ...sources, repos: sources.repos.filter((x) => x !== r) })} />
            ))}
          </ul>
        )}
        <span className="flex items-center gap-2">
          <input
            type="text"
            className={`min-w-0 flex-1 ${box}`}
            value={repo}
            placeholder="owner/repo or a github.com link"
            spellCheck={false}
            onChange={(e) => {
              setRepo(e.currentTarget.value)
              setRepoError(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addRepo()
            }}
          />
          <button onClick={addRepo} disabled={!repo.trim()}>
            Add
          </button>
        </span>
        {repoError && <p className="mt-0 mb-0 text-warn">{repoError}</p>}
        <Muted className="mb-0">
          Stet keeps its own shallow clone of each, through your <code className="font-mono text-[11.5px]">gh</code> login, and brings it up to date before
          every lookup. The first lookup waits for the clone.
        </Muted>
      </Group>

      <Group title="MCP servers">
        {sources.mcpServers.length > 0 && (
          <ul className="grid gap-0.5">
            {sources.mcpServers.map((m) => (
              <SourceRow key={m} label={m} onRemove={() => onChange({ ...sources, mcpServers: sources.mcpServers.filter((x) => x !== m) })} />
            ))}
          </ul>
        )}
        <div className="relative">
          <span className="flex items-center gap-2">
            <input
              type="text"
              className={`min-w-0 flex-1 ${box}`}
              value={server}
              placeholder={platform.commands ? 'Start typing a server name' : 'Server name, as in claude mcp list'}
              spellCheck={false}
              autoComplete="off"
              role="combobox"
              aria-expanded={suggesting && matches.length > 0}
              aria-controls="mcp-suggestions"
              onFocus={() => {
                setSuggesting(true)
                void findServers()
              }}
              onBlur={() => setSuggesting(false)}
              onChange={(e) => {
                setServer(e.currentTarget.value)
                setActive(0)
                setSuggesting(true)
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  if (matches.length) setActive((i) => (Math.min(i, matches.length - 1) + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
                } else if (e.key === 'Enter' || (e.key === 'Tab' && suggesting && highlighted && server.trim())) {
                  e.preventDefault()
                  addServer(suggesting && highlighted ? highlighted : server)
                } else if (e.key === 'Escape' && suggesting) {
                  // Close the list, not the dialog.
                  e.stopPropagation()
                  setSuggesting(false)
                }
              }}
            />
            <button onClick={() => addServer(server)} disabled={!server.trim()}>
              Add
            </button>
          </span>
          {suggesting && (finding || typeof found === 'string' || matches.length > 0) && (
            <ul
              id="mcp-suggestions"
              role="listbox"
              className="absolute top-full right-[60px] left-0 z-10 mt-1 max-h-48 overflow-y-auto rounded-md border border-line bg-panel py-1 shadow-[0_8px_24px_rgb(0_0_0/0.12)]"
            >
              {finding ? (
                <li className="px-2.5 py-1 text-muted">Reading your servers from claude mcp list…</li>
              ) : typeof found === 'string' ? (
                <li className="px-2.5 py-1 text-warn">{found}</li>
              ) : (
                matches.map((n) => (
                  <li
                    key={n}
                    role="option"
                    aria-selected={n === highlighted}
                    className={`cursor-pointer px-2.5 py-1 ${n === highlighted ? 'bg-accent-soft text-accent-deep' : ''}`}
                    // mousedown, not click: the input's blur would close the list first.
                    onMouseDown={(e) => {
                      e.preventDefault()
                      addServer(n)
                    }}
                    onMouseEnter={() => setActive(matches.indexOf(n))}
                  >
                    {n}
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
        <Muted className="mb-0">
          Servers come from your Claude Code setup outside any project (<code className="font-mono text-[11.5px]">claude mcp add --scope user</code>, or a
          claude.ai connector). Stet keeps only their names.
        </Muted>
      </Group>
    </>
  )
}

/**
 * Stet Sync: turn it on for the first computer with the server's address and
 * token, join from another with the setup code, or turn it off here.
 */
function SyncFields({ sync, saved, onChange }: { sync: SyncSetup | undefined; saved: boolean; onChange: (sync: SyncSetup | undefined) => void }) {
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  async function connect(setup: () => SyncSetup) {
    setError(null)
    setBusy(true)
    try {
      const s = setup()
      await checkServer(s)
      onChange(s)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!sync) return
    await navigator.clipboard.writeText(encodeSetup(sync))
    setCopied(true)
  }

  return (
    <>
      <Muted>
        Keeps a pull request's file the same on every computer you write on: the brief, every pass, point, note and conversation, and edits you have not committed yet. Everything is encrypted on this computer before it goes to
        your own Stet Sync server, which stores only what it cannot read. Files outside a pull request stay on this computer.
      </Muted>
      {!platform.files ? (
        <Muted>Sync works in the desktop app.</Muted>
      ) : sync ? (
        <>
          <div className="mb-4 flex items-center gap-2.5 rounded-lg border border-line bg-panel px-3 py-2.5">
            <Cloud size={15} aria-hidden="true" className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1 truncate font-semibold">{hostOf(sync.url)}</span>
            <button className="text-warn" onClick={() => onChange(undefined)}>
              Turn off on this computer
            </button>
          </div>
          <Group title="Add another computer">
            <span className="flex items-center gap-2">
              <button onClick={() => void copy()}>{copied ? 'Copied' : 'Copy setup code'}</button>
            </span>
            <Muted className="mb-0">
              Paste it in Settings ▸ Sync on the other computer. It holds the key to everything you sync, so keep it like a password: lose it and every computer, and what the server holds can't be read.
            </Muted>
          </Group>
        </>
      ) : (
        <>
          <Group title="Join from another computer">
            <label className="field mb-0">
              <span>Setup code</span>
              <input type="password" className="col-span-2" value={code} onChange={(e) => setCode(e.currentTarget.value)} spellCheck={false} placeholder="stet-sync:…" />
            </label>
            <span>
              <button disabled={busy || !code.trim()} onClick={() => void connect(() => decodeSetup(code))}>
                Turn on
              </button>
            </span>
            <Muted className="mb-0">Copy it from Settings ▸ Sync on a computer that already syncs.</Muted>
          </Group>
          <Group title="Or set up your first computer">
            <label className="field mb-0">
              <span>Server</span>
              <input type="url" className="col-span-2" value={url} onChange={(e) => setUrl(e.currentTarget.value)} spellCheck={false} placeholder="https://sync.example.com" />
            </label>
            <label className="field mb-0">
              <span>Token</span>
              <input type="password" className="col-span-2" value={token} onChange={(e) => setToken(e.currentTarget.value)} spellCheck={false} placeholder="STET_SYNC_TOKEN from the server" />
            </label>
            <span>
              <button disabled={busy || !url.trim() || !token.trim()} onClick={() => void connect(() => ({ url: normalizeUrl(url), token: token.trim(), secret: toBase64Url(newSecret()) }))}>
                Turn on
              </button>
            </span>
            <Muted className="mb-0">
              Run the server yourself from <code>apps/sync</code> in Stet's repository (it has a Dockerfile), with <code>STET_SYNC_TOKEN</code> set. Turning on makes this computer's key; then copy the setup code to the others.
            </Muted>
          </Group>
          {busy && <Muted>Checking the server…</Muted>}
          {error && (
            <p className="m-0 text-warn" role="alert">
              {error}
            </p>
          )}
        </>
      )}
      {!saved && <Muted>{sync ? 'Save to start syncing.' : 'Save to stop syncing. What is already synced stays on the server and on this computer.'}</Muted>}
    </>
  )
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
