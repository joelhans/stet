import type { KeyValueStore, OpenedFile, Platform } from './index.js'

function localStore(prefix: string): KeyValueStore {
  return {
    async get(key) {
      return localStorage.getItem(prefix + key)
    },
    async set(key, value) {
      localStorage.setItem(prefix + key, value)
    },
    async delete(key) {
      localStorage.removeItem(prefix + key)
    },
  }
}

type FileHandle = FileSystemFileHandle

const pickerOptions = {
  types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.mdx', '.markdown'] } }],
}

declare global {
  interface Window {
    showOpenFilePicker?: (opts?: unknown) => Promise<FileHandle[]>
    showSaveFilePicker?: (opts?: unknown) => Promise<FileHandle>
  }
}

const hasFsAccess = () => typeof window.showOpenFilePicker === 'function'

async function openWithInput(): Promise<OpenedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.md,.mdx,.markdown,text/markdown'
    input.onchange = async () => {
      const file = input.files?.[0]
      resolve(file ? { name: file.name, text: await file.text(), handle: null } : null)
    }
    input.oncancel = () => resolve(null)
    input.click()
  })
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Uses the File System Access API where available (Chromium) so Save writes
 * back to the opened file; otherwise falls back to <input type=file> and a
 * download.
 */
export const browserPlatform: Platform = {
  name: 'browser',
  store: localStore('stet:'),
  // No keychain in a browser. Same storage, separate prefix so a future
  // desktop adapter can migrate secrets without touching settings.
  secrets: localStore('stet:secret:'),
  fetch: (...args) => fetch(...args),
  // A web page cannot spawn claude, codex, git, or gh, nor read a repo.
  commands: null,
  files: null,
  watchFile: null,
  async pickDirectory() {
    return null
  },
  async openURL(url) {
    window.open(url, '_blank', 'noopener')
  },
  menu: null,
  async openFile() {
    if (!hasFsAccess()) return openWithInput()
    try {
      const [handle] = await window.showOpenFilePicker!(pickerOptions)
      if (!handle) return null
      const file = await handle.getFile()
      return { name: file.name, text: await file.text(), handle }
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return null
      throw e
    }
  },
  async saveFile(handle, suggestedName, text) {
    let h = handle as FileHandle | null
    if (!hasFsAccess()) {
      download(suggestedName, text)
      return { name: suggestedName, text, handle: null }
    }
    try {
      h ??= await window.showSaveFilePicker!({ ...pickerOptions, suggestedName })
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return null
      throw e
    }
    const writable = await h.createWritable()
    await writable.write(text)
    await writable.close()
    return { name: h.name, text, handle: h }
  },
}
