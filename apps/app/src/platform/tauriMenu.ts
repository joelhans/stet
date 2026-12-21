/**
 * The desktop menu bar, built from here so each item calls straight into the
 * app. It replaces Tauri's default menu, so it carries that menu's Edit and
 * Window items too: without them ⌘C, ⌘V and ⌘Z stop reaching the draft on macOS.
 * Every shortcut lives here; App's own key handler stands down when there is a
 * menu, so a key never does its work twice.
 */
import { Menu, MenuItem, Submenu, type MenuItemOptions, type PredefinedMenuItemOptions } from '@tauri-apps/api/menu'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { getVersion } from '@tauri-apps/api/app'
import { LogicalPosition } from '@tauri-apps/api/dpi'
import type { AppMenu, ContextItem, MenuActions, MenuState } from './index.js'

export const mac = navigator.userAgent.includes('Mac')
const sep: PredefinedMenuItemOptions = { item: 'Separator' }

const PREDEFINED = { cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'SelectAll', separator: 'Separator' } as const

/**
 * The right-click menu, a native menu like the menu bar so screen readers and
 * keyboard navigation treat it as one. The edits are the system's own items,
 * which act on the focused draft as the Edit menu's do.
 */
export async function tauriContextMenu(items: ContextItem[], x: number, y: number) {
  const menu = await Menu.new({
    items: items.map((i) => (typeof i === 'string' ? { item: PREDEFINED[i] } : { text: i.text, action: i.run })),
  })
  await menu.popup(new LogicalPosition(x, y))
}

interface Live {
  commit: MenuItem
  pull: MenuItem
  onGitHub: MenuItem
  pane: MenuItem
  exportSession: MenuItem
  recent: Submenu
}

export function tauriMenu(): AppMenu {
  let actions: () => MenuActions
  let live: Promise<Live> | null = null
  let queue: Promise<void> = Promise.resolve()
  let shownRecent = ''

  const item = (text: string, accelerator: string | undefined, run: (a: MenuActions) => void): MenuItemOptions => ({
    text,
    accelerator,
    action: () => run(actions()),
  })

  async function build(): Promise<Live> {
    const commit = await MenuItem.new({ ...item('Commit to Branch…', 'CmdOrCtrl+Shift+C', (a) => a.commit()), enabled: false })
    const pull = await MenuItem.new({ ...item('Pull from Branch', undefined, (a) => a.pullPr()), enabled: false })
    const onGitHub = await MenuItem.new({ ...item('Open PR on GitHub', undefined, (a) => a.openPrOnGitHub()), enabled: false })
    const pane = await MenuItem.new({ ...item('Earlier Draft', 'CmdOrCtrl+Shift+D', (a) => a.pane()), enabled: false })
    const exportSession = await MenuItem.new({ ...item('Export Session…', undefined, (a) => a.exportSession()), enabled: false })
    const recent = await Submenu.new({ text: 'Open Recent', enabled: false, items: [] })
    const settings = item(mac ? 'Settings…' : 'Settings', 'CmdOrCtrl+,', (a) => a.settings())
    // Quit closes the window rather than ending the app outright, so unsaved edits are asked about first (`onWindowClose`); the app ends with its last window.
    const quit: MenuItemOptions = { text: mac ? 'Quit Stet' : 'Quit', accelerator: 'CmdOrCtrl+Q', action: () => void getCurrentWindow().close() }

    const file = await Submenu.new({
      text: 'File',
      items: [
        item('New', 'CmdOrCtrl+N', (a) => a.newDraft()),
        item('Open…', 'CmdOrCtrl+O', (a) => a.open()),
        item('Open PR…', 'CmdOrCtrl+Shift+O', (a) => a.openPr()),
        recent,
        sep,
        item('Save', 'CmdOrCtrl+S', (a) => a.save()),
        pull,
        commit,
        onGitHub,
        exportSession,
        item('Replay Session…', undefined, (a) => a.replay()),
        sep,
        // On macOS Settings and Quit live in the app menu.
        ...(mac ? [{ item: 'CloseWindow' } as const] : [settings, sep, quit]),
      ],
    })
    const edit = await Submenu.new({
      text: 'Edit',
      items: [
        { item: 'Undo' },
        { item: 'Redo' },
        sep,
        { item: 'Cut' },
        { item: 'Copy' },
        { item: 'Paste' },
        { item: 'SelectAll' },
        sep,
        item('Find…', 'CmdOrCtrl+F', (a) => a.find()),
      ],
    })
    const view = await Submenu.new({
      text: 'View',
      items: [
        item('Ask Stet in Write', 'CmdOrCtrl+Shift+K', (a) => a.chorus()),
        item('Brief', 'CmdOrCtrl+Shift+B', (a) => a.brief()),
        item('Reader Card', 'CmdOrCtrl+Shift+L', (a) => a.card()),
        item('Notes in Margin', 'CmdOrCtrl+Shift+M', (a) => a.margin()),
        pane,
        sep,
        item('Read Again', 'CmdOrCtrl+R', (a) => a.reread()),
        ...(mac ? [sep, { item: 'Fullscreen' } as const] : []),
      ],
    })
    const update = import.meta.env.DEV ? [] : [item('Check for updates…', undefined, (a) => a.checkForUpdate())]
    // The first-run screen again: which CLI is signed in, and the sample draft.
    const welcome = item('Show welcome screen', undefined, (a) => a.welcome())
    // On macOS About and Check for updates sit in the app menu; elsewhere they end Help. The name and version are passed
    // because only macOS fills them in itself, and the version is what a bug report asks for.
    const about: PredefinedMenuItemOptions = {
      text: 'About Stet',
      item: {
        About: {
          name: 'Stet',
          version: await getVersion(),
          comments: 'A writing tool that reads and asks. It never writes.',
          copyright: '© 2026 Joel Hans',
          license: 'MIT',
          website: 'https://github.com/joelhans/stet',
          websiteLabel: 'github.com/joelhans/stet',
        },
      },
    }
    const help = await Submenu.new({ text: 'Help', items: mac ? [welcome] : [welcome, ...update, sep, about] })
    const menus: Submenu[] = [file, edit, view]
    if (mac) {
      const app = await Submenu.new({
        text: 'Stet',
        items: [
          { item: { About: null } },
          ...update,
          sep,
          settings,
          sep,
          { item: 'Services' },
          sep,
          { item: 'Hide' },
          { item: 'HideOthers' },
          { item: 'ShowAll' },
          sep,
          quit,
        ],
      })
      const window = await Submenu.new({ text: 'Window', items: [{ item: 'Minimize' }, { item: 'Maximize' }] })
      menus.unshift(app)
      menus.push(window)
    }
    menus.push(help)
    await (await Menu.new({ items: menus })).setAsAppMenu()
    return { commit, pull, onGitHub, pane, exportSession, recent }
  }

  async function apply(state: MenuState) {
    const m = await live!
    await m.commit.setEnabled(state.pr && state.uncommitted)
    await m.onGitHub.setEnabled(state.pr)
    await m.pull.setEnabled(state.pr)
    await m.pane.setEnabled(state.drafts)
    await m.exportSession.setEnabled(state.recording)
    const recent = JSON.stringify(state.recent)
    if (recent === shownRecent) return
    shownRecent = recent
    for (const old of await m.recent.items()) await m.recent.remove(old)
    await m.recent.append(state.recent.map((r) => item(r.label, undefined, (a) => a.openRecent(r.path))))
    await m.recent.setEnabled(state.recent.length > 0)
  }

  return {
    install(get) {
      actions = get
      live ??= build()
      return live.then(() => undefined)
    },
    update(state) {
      // One change at a time, so a quick run of updates cannot interleave its removes and appends.
      queue = queue.then(() => apply(state)).catch((e) => console.error('could not update the menu', e))
      return queue
    },
  }
}
