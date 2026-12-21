/**
 * Everything that differs between the desktop app (Tauri) and the browser
 * dev build goes behind this interface. The rest of the app imports only
 * `platform`. Desktop is the product; the browser build exists for fast UI
 * iteration with `pnpm dev` and cannot spawn the CLI providers.
 */
import type { CommandRunner } from '@stet/core'

/** Reads and writes files by path: recent files, the house guide, a file changed on disk. */
export interface FileSystem {
  read(path: string): Promise<string>
  write(path: string, text: string): Promise<void>
  /** Adds to the end of the file, creating it when it is missing. */
  append(path: string, text: string): Promise<void>
  exists(path: string): Promise<boolean>
  /** Creates the folder and any missing parents. */
  mkdir(path: string): Promise<void>
  /** The app's own data folder, where working copies of PR files live. */
  dataDir(): Promise<string>
}

export interface OpenedFile {
  name: string
  text: string
  /** Opaque handle the platform needs to save back to the same place. A path on desktop. */
  handle: unknown
}

export interface Platform {
  readonly name: 'browser' | 'tauri'
  openFile(): Promise<OpenedFile | null>
  /** Save to the handle from openFile, or prompt for a location when handle is null. */
  saveFile(handle: unknown, suggestedName: string, text: string): Promise<OpenedFile | null>
  /** Small JSON blobs: settings, briefs. */
  store: KeyValueStore
  /** Spawns the user's `claude` / `codex`, and `gh` for pull requests. Desktop only. */
  commands: CommandRunner | null
  /** Files by path. Desktop only. */
  files: FileSystem | null
  /**
   * Calls `onChange` when the file at `path` is written, replaced, or removed
   * by anything else on the machine. Resolves to the function that stops
   * watching. Desktop only.
   */
  watchFile: ((path: string, onChange: () => void) => Promise<() => void>) | null
  /** Asks where to save a session recording (File ▸ Export Session…) and writes it there; false when the writer cancelled. Desktop only. */
  exportFile: ((suggestedName: string, text: string) => Promise<boolean>) | null
  /** Asks for a session recording (`.stet-session.jsonl`, or a recording from `recordings/`) to replay. */
  openSession(): Promise<{ name: string; text: string } | null>
  /** Folder picker returning an absolute path. Desktop only. */
  pickDirectory(): Promise<string | null>
  /** Open a web page in the writer's browser. */
  openURL(url: string): Promise<void>
  /** The native menu bar. Desktop only; the browser build keeps Open, Save, and Settings in the header. */
  menu: AppMenu | null
  /** Change the running app's Dock icon, or restore the bundled icon with null. macOS only. */
  setDockIcon?(png: number[] | null): Promise<void>
  /**
   * Shows Stet's own right-click menu at a point in the window, in place of
   * the system's, which offers Writing Tools on macOS. Null where the system
   * menu stays: the browser build, and Linux, whose menu has no writing tools
   * and where native Cut, Copy and Paste items do nothing in Tauri.
   */
  contextMenu: ((items: ContextItem[], x: number, y: number) => Promise<void>) | null
  /**
   * Asks `mayClose` before the window closes (the close button, Close Window,
   * Quit) and keeps it open when that resolves false. Desktop only.
   */
  onWindowClose: ((mayClose: () => Promise<boolean>) => void) | null
  /**
   * Looks for a newer Stet on GitHub Releases and downloads it. Resolves to
   * null when this one is the newest. Desktop only.
   */
  checkForUpdate: (() => Promise<AppUpdate | null>) | null
}

/** An item of the right-click menu: an edit the system carries out (with its own shortcut and label), or Stet's own. */
export type ContextItem = 'cut' | 'copy' | 'paste' | 'selectAll' | 'separator' | { text: string; run: () => void }

/** A newer Stet, already downloaded. */
export interface AppUpdate {
  version: string
  /** Replaces this copy of Stet with the update and starts it again. */
  install(): Promise<void>
}

/** What the menus do. Called through `install`'s getter, so they are always the app's latest. */
export interface MenuActions {
  newDraft(): void
  open(): void
  openPr(): void
  openRecent(path: string): void
  save(): void
  commit(): void
  /** Look at the PR's branch now and bring in a newer version. */
  pullPr(): void
  openPrOnGitHub(): void
  settings(): void
  find(): void
  brief(): void
  chorus(): void
  card(): void
  margin(): void
  pane(): void
  reread(): void
  welcome(): void
  checkForUpdate(): void
  exportSession(): void
  replay(): void
}

/** What the menus show: which items apply to the open file, and the files under Open Recent. */
export interface MenuState {
  pr: boolean
  uncommitted: boolean
  drafts: boolean
  /** The open file is being recorded, so there is a session to export. */
  recording: boolean
  recent: { path: string; label: string }[]
}

export interface AppMenu {
  /** Sets the menu bar once; the menus call `actions()` when picked. */
  install(actions: () => MenuActions): Promise<void>
  update(state: MenuState): Promise<void>
}

export interface KeyValueStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
}

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

// Both adapters are imported statically so the bundle is the same on every
// platform; only the one for this runtime is touched.
import { browserPlatform } from './browser.js'
import { tauriPlatform } from './tauri.js'

export const platform: Platform = isTauri ? tauriPlatform : browserPlatform
