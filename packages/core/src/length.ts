/** Words of prose in a text (pass it through `proseOf` first to leave out frontmatter, imports, and tags). */
export const wordCount = (text: string): number => (text.match(/[\p{L}\p{N}']+/gu) ?? []).length

/** What a Shape pass asks of the draft's length: a total to reach, or a number of words to lose. */
export type LengthGoal = { to: number } | { by: number }

const WORDS = /(\d[\d,]*(?:\.\d+)?)\s*(k\b)?\s*(?:-\s*)?words?\b/gi
/** Just before the number: a cut of so many words ("by 500", "cut 500", "500 words shorter" is checked after). */
const BY_BEFORE = /\b(?:by|cut|trim|lose|drop|remove|shave(?:\s+off)?|chop|lop(?:\s+off)?)\s+(?:(?:about|around|roughly|some|another|an?\s+other|at\s+least|~)\s+)?$/i
const BY_AFTER = /^\s*(?:shorter|fewer|less|off)\b/i

/**
 * The length the writer asked a pass for, read from their words: "Cut to
 * about 2,000 words" or "a 1.5k-word piece" is a total; "Cut it by 500
 * words", "trim 300 words" or "400 words shorter" is a number to lose.
 * Null when the request names no number of words.
 */
export function lengthGoal(focus: string | undefined): LengthGoal | null {
  for (const m of (focus ?? '').matchAll(WORDS)) {
    const n = Math.round(Number(m[1]!.replace(/,/g, '')) * (m[2] ? 1000 : 1))
    if (!(n > 0)) continue
    const before = focus!.slice(0, m.index)
    const after = focus!.slice(m.index! + m[0].length)
    return BY_BEFORE.test(before) || BY_AFTER.test(after) ? { by: n } : { to: n }
  }
  return null
}

/** The word count a draft should reach, given what it ran when the pass began. */
export const lengthTarget = (goal: LengthGoal, words: number): number => ('to' in goal ? goal.to : Math.max(0, words - goal.by))

/** "About 2,000 words" leaves room: a draft within 5% (and never less than 25 words) of its target is at length. */
export const overTarget = (words: number, target: number): number => {
  const over = words - target
  return over > Math.max(25, Math.round(target * 0.05)) ? over : 0
}
