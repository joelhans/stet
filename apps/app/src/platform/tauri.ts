/**
 * Desktop adapter. Files go through the OS dialogs, settings through the
 * store plugin, and the vendor CLIs through a Rust command that owns the
 * child process.
 */
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { appLocalDataDir } from '@tauri-apps/api/path'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { exists, mkdir, readTextFile, watch, writeTextFile } from '@tauri-apps/plugin-fs'
import { openUrl } from '@tauri-apps/plugin-opener'
import { LazyStore } from '@tauri-apps/plugin-store'
import { check } from '@tauri-apps/plugin-updater'
import { relaunch } from '@tauri-apps/plugin-process'
import type { CommandRequest, CommandResult, CommandRunner } from '@stet/core'
import type { FileSystem, KeyValueStore, OpenedFile, Platform } from './index.js'
import { mac, tauriContextMenu, tauriMenu } from './tauriMenu.js'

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
  append: (path, text) => writeTextFile(path, text, { append: true }),
  exists: (path) => exists(path),
  mkdir: (path) => mkdir(path, { recursive: true }),
  dataDir: () => appLocalDataDir(),
}

export const tauriPlatform: Platform = {
  name: 'tauri',
  store: jsonStore,
  commands,
  files,
  async exportFile(suggestedName, text) {
    const path = await saveDialog({ defaultPath: suggestedName, filters: [{ name: 'Stet session', extensions: ['jsonl'] }] })
    if (!path) return false
    await writeTextFile(path, text)
    return true
  },
  async openSession() {
    const path = await openDialog({ multiple: false, directory: false, filters: [{ name: 'Stet session', extensions: ['jsonl'] }] })
    if (!path) return null
    return { name: baseName(path), text: await readTextFile(path) }
  },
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
  ...(mac ? { setDockIcon: (png: number[] | null) => invoke<void>('set_dock_icon', { png }) } : {}),
  contextMenu: navigator.userAgent.includes('Linux') ? null : tauriContextMenu,
  onWindowClose(mayClose) {
    void getCurrentWindow().onCloseRequested(async (e) => {
      if (!(await mayClose())) e.preventDefault()
    })
  },
  // Downloaded as soon as it is found, so Restart only has to install. On
  // Windows the installer closes the app itself and starts it again.
  checkForUpdate: import.meta.env.DEV ? null : async () => {
    const update = await check()
    if (!update) return null
    await update.download()
    return {
      version: update.version,
      async install() {
        await update.install()
        await relaunch()
      },
    }
  },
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
