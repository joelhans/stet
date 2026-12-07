import { platform } from '../platform/index.js'

/** A file the writer had open, by path. Desktop only; the browser build has no paths. */
export interface RecentFile {
  path: string
  name: string
  openedAt: string
}

const KEY = 'recent'
const MAX = 15

export async function loadRecent(): Promise<RecentFile[]> {
  const raw = await platform.store.get(KEY)
  if (!raw) return []
  try {
    const list = JSON.parse(raw) as unknown
    return Array.isArray(list) ? list.filter((r): r is RecentFile => typeof r?.path === 'string' && typeof r?.name === 'string') : []
  } catch {
    return []
  }
}

/** Put a file at the top of the list. The top entry is the one reopened on launch. */
export async function rememberRecent(path: string, name: string): Promise<RecentFile[]> {
  const rest = (await loadRecent()).filter((r) => r.path !== path)
  const next = [{ path, name, openedAt: new Date().toISOString() }, ...rest].slice(0, MAX)
  await platform.store.set(KEY, JSON.stringify(next))
  return next
}

export async function forgetRecent(path: string): Promise<RecentFile[]> {
  const next = (await loadRecent()).filter((r) => r.path !== path)
  await platform.store.set(KEY, JSON.stringify(next))
  return next
}

export const fileNameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path

/** The folder shown under a file name: its last two path segments. */
export function shortDir(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.slice(-3, -1).join('/')
}
