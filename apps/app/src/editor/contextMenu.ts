import { EditorView } from '@codemirror/view'
import { openSearchPanel } from '@codemirror/search'
import type { Extension } from '@codemirror/state'
import { platform, type ContextItem } from '../platform/index.js'

const mac = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac')

/**
 * Stet's own right-click menu in a draft, in place of the system's, whose
 * Writing Tools (Proofread, Rewrite) would put model text in the draft.
 * Option-right-click on macOS, Shift elsewhere, still opens the system menu
 * whole: spelling suggestions, Look Up, Translate, Speech, Services. `ask` is the same
 * getter the "Ask Stet" chip reads; null while asking is off.
 */
export function contextMenuExtension(ask: () => ((quote: string) => void) | null): Extension {
  return EditorView.domEventHandlers({
    contextmenu(event, view) {
      const show = platform.contextMenu
      if (!show || (mac ? event.altKey : event.shiftKey)) return false
      event.preventDefault()
      // A click outside the selection moves the cursor there, as the system menu does, so Paste lands where it was asked.
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY })
      const inside = view.state.selection.ranges.some((r) => at !== null && !r.empty && at >= r.from && at <= r.to)
      if (at !== null && !inside) view.dispatch({ selection: { anchor: at } })
      view.focus()

      const sel = view.state.selection.main
      const quote = view.state.sliceDoc(sel.from, sel.to).trim()
      const asking = quote ? ask() : null
      const editable = !view.state.readOnly
      const items: ContextItem[] = [
        ...(asking ? [{ text: 'Ask Stet about this passage', run: () => asking(quote) }, 'separator' as const] : []),
        ...(editable ? (['cut', 'copy', 'paste'] as const) : (['copy'] as const)),
        'selectAll',
        'separator',
        { text: 'Find…', run: () => openSearchPanel(view) },
      ]
      void show(items, event.clientX, event.clientY).catch((e) => console.error('could not show the menu', e))
      return true
    },
  })
}

/** Spelling is checked as the writer types; the system's own autocorrect stays off, so nothing changes their words for them. */
export const spellcheck = EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'off', autocapitalize: 'off' })
