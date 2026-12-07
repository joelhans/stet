import { EditorView, keymap, runScopeHandlers, type Panel, type ViewUpdate } from '@codemirror/view'
import type { EditorState, Extension } from '@codemirror/state'
import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  search,
  searchKeymap,
  setSearchQuery,
} from '@codemirror/search'
import { CaseSensitive, ChevronDown, ChevronUp, X, createElement, type IconNode } from 'lucide'

/** Past this many matches the count reads "1000+"; counting every one on each keystroke is not worth it. */
const MAX_COUNT = 1000

/** "3 of 12", "12", "No matches", or nothing while the box is empty. */
export function matchCount(state: EditorState, query: SearchQuery): string {
  if (!query.search || !query.valid) return ''
  const sel = state.selection.main
  let total = 0
  let current = 0
  const cursor = query.getCursor(state)
  for (let m = cursor.next(); !m.done; m = cursor.next()) {
    total++
    if (m.value.from === sel.from && m.value.to === sel.to) current = total
    if (total >= MAX_COUNT) return `${MAX_COUNT}+`
  }
  if (total === 0) return 'No matches'
  return current ? `${current} of ${total}` : `${total}`
}

function icon(node: IconNode) {
  return createElement(node, { width: 14, height: 14, 'stroke-width': 2, 'aria-hidden': 'true' })
}

function iconButton(node: IconNode, title: string, run: () => void): HTMLButtonElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'stet-find-icon'
  el.title = title
  el.setAttribute('aria-label', title)
  el.append(icon(node))
  el.onclick = run
  return el
}

function textButton(label: string, run: () => void): HTMLButtonElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.textContent = label
  el.onclick = run
  return el
}

function input(placeholder: string, label: string): HTMLInputElement {
  const el = document.createElement('input')
  el.type = 'text'
  el.placeholder = placeholder
  el.setAttribute('aria-label', label)
  el.spellcheck = false
  el.autocomplete = 'off'
  return el
}

/**
 * The find and replace bar across the top of the editor: CodeMirror's own
 * search, in Stet's paper and ink. ⌘F opens it with the selection as the
 * query; Enter and Shift+Enter step through matches; Escape closes it.
 */
function findPanel(view: EditorView): Panel {
  const find = input('Find', 'Find')
  find.setAttribute('main-field', 'true')
  const replace = input('Replace', 'Replace with')
  const count = document.createElement('span')
  count.className = 'stet-find-count'
  count.setAttribute('aria-live', 'polite')
  const caseButton = iconButton(CaseSensitive, 'Match case', () => {
    caseSensitive = !caseSensitive
    commit()
  })
  let caseSensitive = false

  function sync(state: EditorState) {
    const q = getSearchQuery(state)
    if (find.value !== q.search) find.value = q.search
    if (replace.value !== q.replace) replace.value = q.replace
    caseSensitive = q.caseSensitive
    caseButton.setAttribute('aria-pressed', String(caseSensitive))
    count.textContent = matchCount(state, q)
  }

  function commit() {
    const query = new SearchQuery({ search: find.value, replace: replace.value, caseSensitive })
    if (!query.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(query) })
    else sync(view.state)
  }

  find.oninput = commit
  replace.oninput = commit
  find.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      ;(e.shiftKey ? findPrevious : findNext)(view)
    }
  }
  replace.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      replaceNext(view)
    }
  }

  const dom = document.createElement('div')
  dom.className = 'stet-find'
  // Escape and ⌘F inside the bar go through the search keymap, as they do in the draft.
  dom.onkeydown = (e) => {
    if (runScopeHandlers(view, e, 'search-panel')) e.preventDefault()
  }
  const findRow = document.createElement('div')
  findRow.className = 'stet-find-row'
  findRow.append(
    find,
    count,
    caseButton,
    iconButton(ChevronUp, 'Previous match (Shift+Enter)', () => findPrevious(view)),
    iconButton(ChevronDown, 'Next match (Enter)', () => findNext(view)),
    iconButton(X, 'Close (Escape)', () => closeSearchPanel(view)),
  )
  const replaceRow = document.createElement('div')
  replaceRow.className = 'stet-find-row'
  replaceRow.append(replace, textButton('Replace', () => replaceNext(view)), textButton('Replace all', () => replaceAll(view)))
  dom.append(findRow, replaceRow)
  sync(view.state)

  return {
    dom,
    top: true,
    // ⌘F opens the bar with the selection as the query; type over it or press Enter.
    mount() {
      find.select()
    },
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.transactions.some((tr) => tr.effects.some((e) => e.is(setSearchQuery)))) sync(update.state)
    },
  }
}

export function findExtension(): Extension {
  return [search({ top: true, createPanel: findPanel }), keymap.of(searchKeymap)]
}
