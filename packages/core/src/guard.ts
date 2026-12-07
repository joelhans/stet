import type { Draft } from './note.js'
import { findQuote } from './anchor.js'

const REWRITE_MIN_WORDS = 6

/**
 * Pull out every "quoted span" in a note body. Critics quote the writer when
 * pointing at text; a quoted span the writer never wrote is a rewrite in
 * disguise ("Try: 'Tunnels drop for three reasons.'").
 */
function quotedSpans(body: string): string[] {
  const out: string[] = []
  // A single quote counts only when it is not inside a word, so the apostrophes in "didn't ... can't" are not a quote.
  const re = /["“]([^"”]+)["”]|(?<![\p{L}\p{N}])'([^']{12,})'(?![\p{L}\p{N}])/gu
  for (let m = re.exec(body); m !== null; m = re.exec(body)) out.push((m[1] ?? m[2] ?? '').trim())
  return out.filter(Boolean)
}

/**
 * Text as a reader sees it, for comparing a quote with the draft: a model
 * quoting the writer drops Markdown links and emphasis, straightens curly
 * quotes, retypes dashes, and changes the case of a first word, and none of
 * that makes the words its own.
 */
const plain = (text: string): string =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|~~|[*`]/g, '')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s*(?:[—–]|--|\s-\s)\s*/g, ' — ')
    .toLowerCase()

/**
 * Whether a body offers prose of its own: a quoted span of REWRITE_MIN_WORDS
 * or more words that does not appear in `corpus`. Short quotes are allowed
 * since a critic may legitimately quote a phrase it questions. A span
 * shortened with an ellipsis is the writer's when each piece of it is.
 */
export function offersWording(corpus: string, body: string): boolean {
  return wordingOffered(corpus, body).length > 0
}

/** The quoted spans in a body that `offersWording` takes as prose of its own. */
export function wordingOffered(corpus: string, body: string): string[] {
  const seen = plain(corpus)
  const theirs = (piece: string) => {
    const words = plain(piece).replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/g, '')
    return words === '' || findQuote(seen, words) !== null
  }
  return quotedSpans(body).filter((span) => span.split(/\s+/).length >= REWRITE_MIN_WORDS && !span.split(/\[…\]|…|\.\.\./).every(theirs))
}

/** Drop drafts that smuggle in prose. Notes are unasked for, so wording in them is never shown. */
export function rejectRewrites(doc: string, drafts: Draft[]): Draft[] {
  return drafts.filter((d) => !offersWording(doc, d.body))
}
