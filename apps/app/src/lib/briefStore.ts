import type { Brief } from '@stet/core'
import { platform } from '../platform/index.js'

// Keyed like the session (see sessionStore.fileKey). Briefs were keyed by
// file name before paths were used; loadBrief still finds those.
const key = (file: string) => `brief:${file}`

async function read(file: string): Promise<Brief | null> {
  const raw = await platform.store.get(key(file))
  if (!raw) return null
  try {
    return JSON.parse(raw) as Brief
  } catch {
    return null
  }
}

export async function loadBrief(file: string, legacyName?: string): Promise<Brief | null> {
  return (await read(file)) ?? (legacyName && legacyName !== file ? read(legacyName) : null)
}

export async function saveBrief(file: string, brief: Brief): Promise<void> {
  await platform.store.set(key(file), JSON.stringify(brief))
}

/** The file moved: its brief goes with it. */
export async function moveBrief(from: string, to: string): Promise<void> {
  const brief = await read(from)
  if (!brief) return
  await saveBrief(to, brief)
  await platform.store.delete(key(from))
}
