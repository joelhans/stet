/**
 * The part of a document a reader would read. Blog posts in a site repo
 * carry YAML frontmatter and, in MDX, `import`/`export` lines, JSX tags, and
 * `{expressions}`; the critic should not ask who the audience for
 * `author: "Joel"` is, nor count `<Tabs defaultValue="audit">` as a paragraph.
 *
 * Masked regions are replaced with spaces of the same length, so every
 * offset in the result is the same offset in the original and a quote the
 * critic copies from the prose still anchors in the full document.
 *
 * JSX is masked at the tag level: the tags and their attributes go, the text
 * between them stays, because `<Callout>Tunnels drop for three reasons.</Callout>`
 * is still prose the reader sees. A self-closing component, `<Snippet file="x" />`,
 * carries its content elsewhere, so it leaves a same-length `[Snippet]` marker
 * (blank when the tag is shorter than its name): the model is told a marker
 * stands for content the reader sees and it does not, so it stops asking the
 * writer to explain what the component already covers. A `{NAME}` or `{post.count}`
 * expression is a value the page fills in, so it keeps its name between brackets,
 * `[NAME]`, the same length; any other expression is blanked. Code fences and inline
 * code are left alone; what is in them is code the reader sees.
 */
export function proseOf(doc: string): string {
  let out = doc
  const fm = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(doc)
  if (fm && fm.index === 0) out = blank(fm[0]) + doc.slice(fm[0].length)

  let inFence = false
  // A JSX opening tag may spread its attributes over several lines; carry the open state across lines,
  // with the marker still owed when a self-closing tag's first line was too short to hold it.
  const open: OpenTag = { inTag: false, owed: null }
  const lines = out.split('\n')
  return lines
    .map((line, i) => {
      if (/^(```|~~~)/.test(line)) {
        inFence = !inFence
        return line
      }
      if (inFence) return line
      if (/^(import|export)\s/.test(line)) return blank(line)
      return maskMarkup(line, open, () => selfClosesAhead(lines, i + 1))
    })
    .join('\n')
}

/** `<Tag attr="x">`, `</Tag>`, `<Tag />`, HTML tags too; and `{expression}`. */
const TAG = /<\/?[A-Za-z][\w.:-]*(?:\s[^<>]*)?\/?>/g
const EXPRESSION = /\{[^{}\n]*\}/g
/** An expression that is only a name, `{NUMBER_ACCOUNTS_SUSPENDED}` or `{frontmatter.date}`: a value the reader sees. */
const VALUE = /^\{\s*[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*\}$/
const TAG_OPEN = /<[A-Za-z][\w.:-]*(?:\s[^<>]*)?$/
const SELF_CLOSING_LINE = /^(\s*)(<([A-Za-z][\w.:-]*)(?:\s[^<>]*)?\/>)(\s*)$/

type OpenTag = { inTag: boolean; owed: string | null }

/**
 * Mask tags and expressions in one line, skipping inline code spans. A tag
 * whose `>` is on a later line masks to the end of the line and reports the
 * tag as still open, so the following lines mask up to the `>`. Whether that
 * tag self-closes is read ahead; its marker goes on the first of its lines
 * with room for it.
 */
function maskMarkup(line: string, open: OpenTag, selfClosesAhead: () => boolean): string {
  let rest = line
  let prefix = ''
  if (open.inTag) {
    const close = line.indexOf('>')
    const region = close === -1 ? line : line.slice(0, close + 1)
    prefix = (open.owed && marker(open.owed, region)) ?? blank(region)
    if (prefix !== blank(region)) open.owed = null
    if (close === -1) return prefix
    rest = line.slice(close + 1)
    open.inTag = false
    open.owed = null
  }
  // A self-closing component on a line of its own is a block whose content lives elsewhere; it leaves its name.
  // One inside a sentence (`<br />`, an icon) is blanked like any other tag, so the sentence still reads.
  const block = SELF_CLOSING_LINE.exec(rest)
  if (block) {
    const [, lead = '', tag = '', name = '', trail = ''] = block
    return prefix + lead + (marker(name, tag) ?? blank(tag)) + trail
  }
  const masked = rest
    .split(/(`[^`]*`)/)
    .map((part, i) => {
      if (i % 2 === 1) return part // inside inline code
      let p = part.replace(TAG, blank).replace(EXPRESSION, (e) => (VALUE.test(e) ? `[${e.slice(1, -1)}]` : blank(e)))
      const unclosed = TAG_OPEN.exec(p)
      if (unclosed) {
        const name = /^<([\w.:-]+)/.exec(unclosed[0])?.[1] ?? ''
        const isBlock = i === 0 && p.slice(0, unclosed.index).trim() === '' && selfClosesAhead()
        const mark = isBlock ? marker(name, unclosed[0]) : null
        p = p.slice(0, unclosed.index) + (mark ?? blank(unclosed[0]))
        open.inTag = true
        open.owed = isBlock && !mark ? name : null
      }
      return p
    })
    .join('')
  return prefix + masked
}

/** `[Name]` padded to the region's length, or null when it would not fit. */
function marker(name: string, region: string): string | null {
  const mark = `[${name}]`
  return mark.length <= region.length ? mark + blank(region.slice(mark.length)) : null
}

/** Whether the tag left open at the end of a line ends in `/>` when its `>` arrives. */
function selfClosesAhead(lines: string[], from: number): boolean {
  for (const line of lines.slice(from)) {
    const close = line.indexOf('>')
    if (close !== -1) return close > 0 && line[close - 1] === '/'
  }
  return false
}

/** Same length, same line breaks, nothing to read. */
function blank(text: string): string {
  return text.replace(/[^\n]/g, ' ')
}
