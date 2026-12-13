import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSettings, saveSettings } from './settings.js'
import { platform } from '../platform/index.js'

vi.mock('../platform/index.js', () => ({ platform: { store: { get: vi.fn(), set: vi.fn() } } }))

describe('settings', () => {
  let raw: string | null
  beforeEach(() => {
    raw = null
    vi.mocked(platform.store.get).mockImplementation(async () => raw)
    vi.mocked(platform.store.set).mockClear().mockImplementation(async (_, value) => { raw = value })
  })

  it('keeps the first quartet across startup effects and launches without an explicit save', async () => {
    const [first, concurrent] = await Promise.all([loadSettings(), loadSettings()])
    expect(first).toMatchObject({ theme: 'light', palette: 'spearmint', liveMarkdown: true, draftFont: { face: 'manrope', size: 18 } })
    expect(first.quartet).toHaveLength(4)
    expect(concurrent.quartet).toEqual(first.quartet)
    expect((await loadSettings()).quartet).toEqual(first.quartet)
    expect(platform.store.set).toHaveBeenCalledTimes(1)
  })

  it('preserves a saved draft font and system preference when adding the quartet', async () => {
    const old = { theme: 'system', draftFont: { face: 'duo', size: 16, width: 'wide', custom: '' } }
    raw = JSON.stringify(old)
    const migrated = await loadSettings()
    expect(migrated).toMatchObject(old)
    expect(await loadSettings()).toEqual(migrated)
  })

  it('round-trips source mode, the palette and a customized quartet', async () => {
    const settings = await loadSettings()
    const quartet = settings.quartet.map((reader) => ({ ...reader, locked: true }))
    await saveSettings({ ...settings, liveMarkdown: false, palette: 'periwinkle', quartet, dockReader: 'Lou' })
    expect(await loadSettings()).toMatchObject({ liveMarkdown: false, palette: 'periwinkle', quartet, dockReader: 'Lou' })
  })

  it('repairs a malformed quartet once and rejects unknown appearance choices', async () => {
    raw = JSON.stringify({ quartet: [], liveMarkdown: 'false', palette: 'unknown', theme: 'dark' })
    const settings = await loadSettings()
    expect(settings).toMatchObject({ theme: 'dark', liveMarkdown: true, palette: 'spearmint' })
    expect(settings.quartet).toHaveLength(4)
    expect(await loadSettings()).toEqual(settings)
    expect(platform.store.set).toHaveBeenCalledTimes(1)
  })
})

describe('appearance preview', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('follows system changes without replacing the saved theme and palette during preview', async () => {
    const dataset = {}
    const stored = new Map<string, string>()
    const media = { matches: true, addEventListener: vi.fn() }
    vi.stubGlobal('window', { matchMedia: () => media })
    vi.stubGlobal('document', { documentElement: { dataset } })
    vi.stubGlobal('localStorage', { setItem: stored.set.bind(stored) })
    const { applyTheme, previewTheme } = await import('./theme.js')
    applyTheme('system', 'midnight')
    expect(dataset).toEqual({ theme: 'dark', palette: 'midnight' })
    media.matches = false
    media.addEventListener.mock.calls[0]![1]()
    expect(dataset).toEqual({ theme: 'light', palette: 'midnight' })
    previewTheme('dark', 'spearmint')
    expect(dataset).toEqual({ theme: 'dark', palette: 'spearmint' })
    expect(stored.get('stet:theme')).toBe('system')
    expect(stored.get('stet:palette')).toBe('midnight')
  })
})
