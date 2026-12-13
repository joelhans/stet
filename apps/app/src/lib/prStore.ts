import { platform } from '../platform/index.js'
import type { PrFile } from './github.js'

/**
 * Working copies of files pulled from pull requests, and what each one was
 * pulled from. A working copy is an ordinary file in the app's data folder,
 * so Save, Recent, the notes and the brief treat it like any other; this
 * record is what lets it be committed back. Desktop only.
 */
const key = (path: string) => `pr:${path}`

export async function loadPrFile(path: string): Promise<PrFile | null> {
  const raw = await platform.store.get(key(path))
  return raw ? (JSON.parse(raw) as PrFile) : null
}

export async function savePrFile(path: string, file: PrFile): Promise<void> {
  await platform.store.set(key(path), JSON.stringify(file))
}

/** Where the working copy of a PR's file lives: one folder per PR, the repo's own path under it. */
export async function workingCopyPath(file: Pick<PrFile, 'owner' | 'repo' | 'number' | 'path'>): Promise<string> {
  const dir = await platform.files!.dataDir()
  return `${dir.replace(/[\\/]$/, '')}/pulls/${file.owner}/${file.repo}/${file.number}/${file.path}`
}

export async function forgetPrFile(path: string): Promise<void> {
  await platform.store.delete(key(path))
}
