import type { Range } from './note.js'

/** A stretch of the draft a critic can read on its own. Offsets index the string it was cut from. */
export interface Section extends Range {
  text: string
  /** The heading line that opens it, when there is one. */
  heading: string | null
}

/** Sections shorter than this are read together with the next one. */
const MIN_WORDS = 60
/** Sections longer than this are cut at a paragraph break. */
const MAX_WORDS = 450

const words = (s: string) => s.split(/\s+/).filter(Boolean).length

/**
 * Cut a draft into sections at its headings, so the critic can read each in
 * its own call and the writer sees notes arrive section by section. Short
 * sections join the next one; long ones split at paragraph breaks. Masking
 * keeps offsets, so a section cut from `proseOf(doc)` indexes `doc` too.
 */
export function splitSections(doc: string): Section[] {
  const atHeadings = cutAtHeadings(doc)
  const sized = atHeadings.flatMap(splitLong)
  return joinShort(sized).filter((s) => s.text.trim() !== '')
}

function cutAtHeadings(doc: string): Section[] {
  const sections: Section[] = []
  let from = 0
  let heading: string | null = null
  const re = /^#{1,6} .*$/gm
  for (const m of doc.matchAll(re)) {
    const at = m.index
    if (at > from) sections.push({ from, to: at, text: doc.slice(from, at), heading })
    from = at
    heading = m[0]
  }
  if (from < doc.length) sections.push({ from, to: doc.length, text: doc.slice(from), heading })
  return sections
}

function splitLong(section: Section): Section[] {
  if (words(section.text) <= MAX_WORDS) return [section]
  const out: Section[] = []
  let from = section.from
  let count = 0
  let heading = section.heading
  const breaks = [...section.text.matchAll(/\n\s*\n/g)]
  for (const b of breaks) {
    const at = section.from + b.index + b[0].length
    count += words(section.text.slice(from - section.from, at - section.from))
    if (count >= MAX_WORDS) {
      out.push({ from, to: at, text: section.text.slice(from - section.from, at - section.from), heading })
      from = at
      count = 0
      heading = null
    }
  }
  if (from < section.to) out.push({ from, to: section.to, text: section.text.slice(from - section.from), heading })
  return out
}

function joinShort(sections: Section[]): Section[] {
  const out: Section[] = []
  for (const s of sections) {
    const last = out[out.length - 1]
    if (last && words(last.text) < MIN_WORDS) {
      out[out.length - 1] = { from: last.from, to: s.to, text: last.text + s.text, heading: last.heading ?? s.heading }
    } else {
      out.push(s)
    }
  }
  // A short closing section joins the one before it.
  const last = out[out.length - 1]
  const prev = out[out.length - 2]
  if (last && prev && words(last.text) < MIN_WORDS) {
    out.splice(out.length - 2, 2, { from: prev.from, to: last.to, text: prev.text + last.text, heading: prev.heading })
  }
  return out
}

/** The headings in order, for telling a critic where a section sits in the piece. */
export function outlineOf(sections: Section[]): string[] {
  return sections.flatMap((s) => (s.heading ? [s.heading] : []))
}
