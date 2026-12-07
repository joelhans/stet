/**
 * Desktop adapter. Files go through the OS dialogs, settings through the
 * store plugin, secrets through the OS keychain (a Rust command), model HTTP
 * through the http plugin (no CORS), and the vendor CLIs through a Rust
 * command that owns the child process.
 */
import { invoke } from '@tauri-apps/api/core'
import { appLocalDataDir } from '@tauri-apps/api/path'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { exists, mkdir, readTextFile, watch, writeTextFile } from '@tauri-apps/plugin-fs'
import { fetch as httpFetch } from '@tauri-apps/plugin-http'
import { openUrl } from '@tauri-apps/plugin-opener'
import { LazyStore } from '@tauri-apps/plugin-store'
import type { CommandRequest, CommandResult, CommandRunner } from '@stet/core'
import type { FileSystem, KeyValueStore, OpenedFile, Platform } from './index.js'
import { tauriMenu } from './tauriMenu.js'

const FILTERS = [{ name: 'Markdown', extensions: ['md', 'mdx', 'markdown'] }]
const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path

const store = new LazyStore('stet.json')

const jsonStore: KeyValueStore = {
  async get(key) {
    return (await store.get<string>(key)) ?? null
  },
  async set(key, value) {
    await store.set(key, value)
    await store.save()
  },
  async delete(key) {
    await store.delete(key)
    await store.save()
  },
}

// The OS keychain, with the settings file as a fallback for machines without
// one (a Linux box with no Secret Service). The fallback is logged, not silent.
const keychain: KeyValueStore = {
  async get(key) {
    try {
      return await invoke<string | null>('secret_get', { key })
    } catch (e) {
      console.warn('keychain unavailable, reading from store', e)
      return jsonStore.get(`secret:${key}`)
    }
  },
  async set(key, value) {
    try {
      await invoke('secret_set', { key, value })
    } catch (e) {
      console.warn('keychain unavailable, writing to store', e)
      await jsonStore.set(`secret:${key}`, value)
    }
  },
  async delete(key) {
    await jsonStore.delete(`secret:${key}`)
    try {
      await invoke('secret_delete', { key })
    } catch {
      /* nothing in the keychain to delete */
    }
  },
}

const commands: CommandRunner = {
  async run(req: CommandRequest, signal?: AbortSignal): Promise<CommandResult> {
    const runId = crypto.randomUUID()
    const onAbort = () => void invoke('cancel_command', { runId })
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      return await invoke<CommandResult>('run_command', { runId, req })
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
  },
  detect: (program) => invoke<string | null>('detect_command', { program }),
}

const files: FileSystem = {
  read: (path) => readTextFile(path),
  write: (path, text) => writeTextFile(path, text),
  exists: (path) => exists(path),
  mkdir: (path) => mkdir(path, { recursive: true }),
  dataDir: () => appLocalDataDir(),
}

export const tauriPlatform: Platform = {
  name: 'tauri',
  store: jsonStore,
  secrets: keychain,
  fetch: httpFetch,
  commands,
  files,
  // The folder is watched, not the file: editors and git replace a file by
  // writing a new one and renaming it over the old, which a watch on the
  // file itself loses track of.
  async watchFile(path, onChange) {
    const name = baseName(path)
    const dir = path.slice(0, path.length - name.length) || '.'
    return watch(
      dir,
      (event) => {
        if (event.paths.some((p) => baseName(p) === name)) onChange()
      },
      { recursive: false, delayMs: 300 },
    )
  },
  async pickDirectory() {
    const path = await openDialog({ multiple: false, directory: true })
    return typeof path === 'string' ? path : null
  },
  openURL: (url) => openUrl(url),
  menu: tauriMenu(),
  async openFile() {
    const path = await openDialog({ multiple: false, directory: false, filters: FILTERS })
    if (!path) return null
    return { name: baseName(path), text: await readTextFile(path), handle: path }
  },
  async saveFile(handle, suggestedName, text) {
    let path = typeof handle === 'string' ? handle : null
    path ??= await saveDialog({ defaultPath: suggestedName, filters: FILTERS })
    if (!path) return null
    await writeTextFile(path, text)
    return { name: baseName(path), text, handle: path }
  },
}
