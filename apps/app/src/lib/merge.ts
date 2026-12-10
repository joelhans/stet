/**
 * Three-way merge for a pull request's working copy: the version the writer
 * pulled (`base`), their text (`mine`), and the branch's newer version
 * (`theirs`). A change on one side only is taken as it is. Where both sides
 * changed the same paragraph, the merge retries word by word, so edits to
 * different sentences of one paragraph still combine; only what is left
 * becomes a conflict, kept whole from both sides between git's markers for
 * the writer to settle by hand.
 */

export interface Merged {
  text: string
  /** Places both sides changed differently, marked in `text`. */
  conflicts: number
}

export const MINE_MARK = '<<<<<<< yours'
export const SPLIT_MARK = '======='
export const theirsMark = (branch: string) => `>>>>>>> ${branch}`

/** Conflict markers the writer has not settled yet. */
export const hasConflictMarks = (text: string): boolean =>
  /^<<<<<<< /m.test(text) && /^=======$/m.test(text) && /^>>>>>>> /m.test(text)

export function merge3(base: string, mine: string, theirs: string, branch: string): Merged {
  if (mine === theirs || theirs === base) return { text: mine, conflicts: 0 }
  if (mine === base) return { text: theirs, conflicts: 0 }
  const lines = (s: string) => s.split(/(?<=\n)/)
  let conflicts = 0
  const out = mergeTokens(lines(base), lines(mine), lines(theirs), (b, m, t) => {
    // Both sides rewrote the same paragraph: try again a word at a time.
    const words = (s: string) => s.match(/\s+|\S+/g) ?? []
    const inner = mergeTokens(words(b), words(m), words(t), () => null)
    if (inner !== null) return inner
    conflicts++
    const end = (s: string) => (s === '' || s.endsWith('\n') ? s : s + '\n')
    return `${MINE_MARK}\n${end(m)}${SPLIT_MARK}\n${end(t)}${theirsMark(branch)}\n`
  })
  return { text: out!, conflicts }
}

interface Hunk {
  start: number
  end: number
  insert: string[]
}

/**
 * Merges token lists; `clash` settles a stretch both sides changed
 * differently (base, mine, theirs as text), or returns null to fail the merge.
 */
function mergeTokens(
  base: string[],
  mine: string[],
  theirs: string[],
  clash: (base: string, mine: string, theirs: string) => string | null,
): string | null {
  const hunks = [
    ...diff(base, mine).map((h) => ({ ...h, side: 0 })),
    ...diff(base, theirs).map((h) => ({ ...h, side: 1 })),
  ].sort((a, b) => a.start - b.start || a.end - b.end)
  let out = ''
  let at = 0
  let i = 0
  while (i < hunks.length) {
    // A run of hunks whose stretches of base overlap or touch is settled together.
    const group = [hunks[i]!]
    let hi = hunks[i]!.end
    for (i++; i < hunks.length && hunks[i]!.start <= hi; i++) {
      group.push(hunks[i]!)
      hi = Math.max(hi, hunks[i]!.end)
    }
    const lo = group[0]!.start
    out += base.slice(at, lo).join('')
    at = hi
    const ofSide = (side: number) => apply(base, lo, hi, group.filter((h) => h.side === side))
    const m = ofSide(0)
    const t = ofSide(1)
    if (!group.some((h) => h.side === 1)) out += m
    else if (!group.some((h) => h.side === 0) || m === t) out += t
    else {
      const settled = clash(base.slice(lo, hi).join(''), m, t)
      if (settled === null) return null
      out += settled
    }
  }
  return out + base.slice(at).join('')
}

/** base[lo, hi) with one side's hunks in it applied. */
function apply(base: string[], lo: number, hi: number, hunks: Hunk[]): string {
  let out = ''
  let at = lo
  for (const h of hunks) {
    out += base.slice(at, h.start).join('') + h.insert.join('')
    at = h.end
  }
  return out + base.slice(at, hi).join('')
}

/** What turns `a` into `b`: stretches of `a` and what replaces each, from a longest common subsequence. */
export function diff(a: string[], b: string[]): Hunk[] {
  let pre = 0
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++
  let suf = 0
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++
  const x = a.slice(pre, a.length - suf)
  const y = b.slice(pre, b.length - suf)
  if (x.length === 0 && y.length === 0) return []
  const n = x.length
  const m = y.length
  // Past a few million cells the middle is one replacement; a post never gets near it.
  if (n === 0 || m === 0 || n * m > 4_000_000) return [{ start: pre, end: pre + n, insert: y }]
  // lcs[i][j]: the longest common subsequence of x[i..] and y[j..].
  const w = m + 1
  const lcs = new Uint32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i * w + j] = x[i] === y[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!)
  const hunks: Hunk[] = []
  let open: Hunk | null = null
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && x[i] === y[j]) {
      if (open) hunks.push(open)
      open = null
      i++
      j++
      continue
    }
    open ??= { start: pre + i, end: pre + i, insert: [] }
    if (j < m && (i === n || lcs[i * w + j + 1]! >= lcs[(i + 1) * w + j]!)) open.insert.push(y[j++]!)
    else {
      i++
      open.end = pre + i
    }
  }
  if (open) hunks.push(open)
  return hunks
}
