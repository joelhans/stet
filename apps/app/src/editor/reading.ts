import { EditorView, layer, type LayerMarker } from '@codemirror/view'
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state'
import { findQuote, type Range, type Spot } from '@stet/core'

/** Replace the stretches the model is reading right now. Offsets are relative to the doc at dispatch time. */
export const setReading = StateEffect.define<Range[]>()

interface Passages {
  spots: Spot[]
  at: number
  label?: string
}
export const setHere = StateEffect.define<Passages | null>()

/** A stretch at the model, with the word beside its brace. */
interface Stretch extends Range {
  label: string
}

/**
 * What the brace says. Mostly "reading…"; now and then something with more
 * character, picked when a stretch first goes to the model and kept until
 * it comes back, so the word does not flicker between measures.
 */
const PLAIN = 'reading…'
const PLAYFUL = ['taking a gander…', 'having a look…', 'perusing…', 'poring over this…', 'squinting at this…', 'mulling this over…', 'chewing on this…']
const pickLabel = () => (Math.random() < 0.25 ? PLAYFUL[Math.floor(Math.random() * PLAYFUL.length)]! : PLAIN)

/**
 * Where the reader is. Each stretch is mapped through edits so the brace
 * stays beside the same lines while the writer keeps typing; it goes when
 * the read is done, or when the stretch is deleted.
 */
const readingField = StateField.define<Stretch[]>({
  create: () => [],
  update(stretches, tr) {
    let next = stretches
    if (tr.docChanged) {
      next = next
        .map((r) => ({ ...r, from: tr.changes.mapPos(r.from, 1), to: tr.changes.mapPos(r.to, -1) }))
        .filter((r) => r.to > r.from)
    }
    for (const effect of tr.effects) {
      if (!effect.is(setReading)) continue
      const known = next
      next = effect.value.map((r) => ({ ...r, label: known.find((k) => k.from === r.from && k.to === r.to)?.label ?? pickLabel() }))
    }
    return next
  },
})

/** Keep the numbering stable even when a passage disappears. */
const hereField = StateField.define<Passages | null>({
  create: () => null,
  update(here, tr) {
    let next = here
    if (next && tr.docChanged) {
      let at = next.at
      const spots = next.spots.map((s, i) => {
        const old = s.anchor
        if (!old) return { ...s, anchor: findQuote(tr.newDoc.toString(), s.quote) }
        let replaced = false
        tr.changes.iterChangedRanges((a, b, c, d) => {
          if (a <= old.from && b >= old.to && (a < old.from || b > old.to || tr.newDoc.sliceString(c, d).includes('\n'))) replaced = true
        })
        if (replaced) return { ...s, anchor: findQuote(tr.newDoc.toString(), s.quote, old.from) }
        const from = tr.changes.mapPos(old.from, -1)
        const to = tr.changes.mapPos(old.to, 1)
        if (to <= from) return { ...s, anchor: null }
        if (tr.changes.touchesRange(old.from, old.to) && tr.isUserEvent('input')) at = i
        return { quote: tr.newDoc.sliceString(from, to), anchor: { from, to } }
      })
      next = { ...next, spots, at }
    }
    for (const effect of tr.effects) if (effect.is(setHere)) next = effect.value
    return next
  },
})

/**
 * One brace, drawn in the margin to the left of the lines at the model,
 * its word at the cusp. It lives in a layer, outside the text flow, so
 * nothing moves when it appears.
 */
class BraceMarker implements LayerMarker {
  constructor(
    readonly left: number,
    readonly top: number,
    readonly height: number,
    readonly label: string,
    readonly here = false,
  ) {}

  eq(other: BraceMarker) {
    return this.left === other.left && this.top === other.top && this.height === other.height && this.label === other.label && this.here === other.here
  }

  draw() {
    const dom = document.createElement('div')
    dom.className = this.here ? 'mn-reading mn-here' : 'mn-reading'
    const svg = dom.appendChild(document.createElementNS(SVG, 'svg'))
    svg.appendChild(document.createElementNS(SVG, 'path'))
    dom.appendChild(document.createElement('span'))
    this.place(dom)
    return dom
  }

  update(dom: HTMLElement, prev: BraceMarker) {
    if (!this.eq(prev)) this.place(dom)
    return true
  }

  private place(dom: HTMLElement) {
    dom.style.left = `${this.left}px`
    dom.style.top = `${this.top}px`
    dom.style.height = `${this.height}px`
    const svg = dom.firstChild as SVGSVGElement
    svg.setAttribute('viewBox', `0 0 ${BRACE_WIDTH} ${this.height}`)
    svg.setAttribute('height', String(this.height))
    ;(svg.firstChild as SVGPathElement).setAttribute('d', bracePath(this.height))
    dom.lastChild!.textContent = this.label
  }
}

const SVG = 'http://www.w3.org/2000/svg'
const BRACE_WIDTH = 10

/**
 * A curly brace the height of the stretch: curls toward the text at both
 * ends, a cusp pointing into the margin at the middle. The curls shrink
 * for a stretch too short to hold them at full size.
 */
function bracePath(height: number): string {
  const w = BRACE_WIDTH
  const stem = w / 2
  const mid = height / 2
  const r = Math.min(7, Math.max(1, mid / 2))
  const inset = 0.75 // keep the round caps inside the box
  return [
    `M ${w} ${inset}`,
    `Q ${stem} ${inset} ${stem} ${r + inset}`,
    `L ${stem} ${mid - r}`,
    `Q ${stem} ${mid} 0 ${mid}`,
    `Q ${stem} ${mid} ${stem} ${mid + r}`,
    `L ${stem} ${height - r - inset}`,
    `Q ${stem} ${height - inset} ${w} ${height - inset}`,
  ].join(' ')
}

function braces(view: EditorView): BraceMarker[] {
  const here = view.state.field(hereField)
  const reading = view.state.field(readingField)
  // The reading braces sit in the left margin; the point's mark sits in the right one, facing the Shape card.
  const ranges: (Stretch & { here?: boolean })[] = [...reading]
  here?.spots.forEach(({ anchor }, i) => {
    if (!anchor) return
    const label = here.label ?? (here.spots.length === 1 ? 'here' : `${i + 1}${i === here.at ? ' · here' : ''}`)
    ranges.push({ ...anchor, label, here: true })
  })
  if (!ranges.length) return []
  const doc = view.state.doc
  // The layer sits at the top-left of the scrolled content; put document and content positions in that space.
  const scroller = view.scrollDOM.getBoundingClientRect()
  const baseTop = scroller.top - view.scrollDOM.scrollTop * view.scaleY
  const baseLeft = scroller.left - view.scrollDOM.scrollLeft * view.scaleX
  const content = view.contentDOM.getBoundingClientRect()
  const left = (content.left - baseLeft) / view.scaleX + BRACE_INSET
  const right = (content.right - baseLeft) / view.scaleX - BRACE_INSET - BRACE_WIDTH
  const out: BraceMarker[] = []
  for (const r of ranges) {
    // Sections carry the blank lines before the next heading; the bracket stops at the last word.
    const end = r.from + doc.sliceString(r.from, Math.min(r.to, doc.length)).trimEnd().length
    if (end <= r.from) continue
    const first = view.lineBlockAt(r.from)
    const last = view.lineBlockAt(end - 1)
    const top = (view.documentTop - baseTop) / view.scaleY + first.top
    // Two quotes in one paragraph share a brace rather than overprinting its label.
    const same = r.here ? out.findIndex((m) => m.here && m.top === Math.round(top)) : -1
    const marker = new BraceMarker(Math.round(r.here ? right : left), Math.round(top), Math.round(last.bottom - first.top), r.label, r.here)
    if (same >= 0) {
      const prev = out[same]!
      out[same] = new BraceMarker(marker.left, marker.top, Math.max(marker.height, prev.height), `${prev.label}, ${r.label}`, true)
    } else out.push(marker)
  }
  return out
}

/** How far the brace sits inside the content's left padding (the text starts 24px in). */
const BRACE_INSET = 4

const readingLayer = layer({
  above: false,
  class: 'mn-reading-layer',
  markers: braces,
  update: (update) =>
    update.docChanged ||
    update.viewportChanged ||
    update.startState.field(readingField) !== update.state.field(readingField) ||
    update.startState.field(hereField) !== update.state.field(hereField),
})

const theme = EditorView.baseTheme({
  // A thin brace in the margin, the reader's color at low strength: present, not loud.
  '.mn-reading': {
    width: `${BRACE_WIDTH}px`,
    pointerEvents: 'none',
  },
  '.mn-reading > svg': {
    position: 'absolute',
    left: '0',
    top: '0',
    width: `${BRACE_WIDTH}px`,
    overflow: 'visible',
    fill: 'none',
    stroke: 'color-mix(in oklch, var(--color-accent) 32%, transparent)',
    strokeWidth: '1.25',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  },
  '.mn-reading > span': {
    position: 'absolute',
    right: `${BRACE_WIDTH + 8}px`,
    top: '50%',
    transform: 'translateY(-50%)',
    fontFamily: 'var(--font-sans)',
    fontSize: '13px',
    lineHeight: '1',
    whiteSpace: 'nowrap',
    color: 'color-mix(in oklch, var(--color-accent) 60%, transparent)',
  },
  // The point on screen is about this passage: the same brace, in the accent at full strength.
  // Mirrored into the right margin, its cusp and label toward the card.
  '.mn-here > svg': { stroke: 'var(--color-accent)', strokeWidth: '1.5', transform: 'scaleX(-1)' },
  '.mn-here > span': { color: 'var(--color-accent-deep)', right: 'auto', left: `${BRACE_WIDTH + 8}px` },
})

export function readingExtension(): Extension {
  return [readingField, hereField, readingLayer, theme]
}

/** The passage the point on screen is about, where it sits now; null when none is marked. */
export const passagesOf = (state: EditorState) => state.field(hereField, false) ?? null
export function hereOf(state: EditorState): Range | null {
  const here = passagesOf(state)
  return here?.spots[here.at]?.anchor ?? null
}
