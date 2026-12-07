import { platform } from '../platform/index.js'

const KEY = 'margin'

/**
 * Whether every note shows as a bubble in the margin, or only the one whose
 * pin the writer clicked. Off by default: the pins say where the notes are,
 * and the draft stays clear until the writer asks to see them all.
 */
export async function loadMarginOpen(): Promise<boolean> {
  return (await platform.store.get(KEY)) === 'open'
}

export async function saveMarginOpen(open: boolean): Promise<void> {
  await platform.store.set(KEY, open ? 'open' : 'closed')
}

/** The Shape card's width, as the writer last dragged it; the same for every file. */
export const CARD_DEFAULT = 420

export async function loadCardWidth(): Promise<number> {
  const w = Number(await platform.store.get('cardWidth'))
  return Number.isFinite(w) && w > 0 ? w : CARD_DEFAULT
}

export async function saveCardWidth(width: number): Promise<void> {
  await platform.store.set('cardWidth', String(width))
}

/** The draft column's width in px, as the writer last dragged it, or null for the default measure (72ch); the same for every file. */
export async function loadDraftWidth(): Promise<number | null> {
  const w = Number(await platform.store.get('draftWidth'))
  return Number.isFinite(w) && w > 0 ? w : null
}

export async function saveDraftWidth(width: number | null): Promise<void> {
  await platform.store.set('draftWidth', width === null ? '' : String(width))
}
