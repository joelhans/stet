import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { yamlFrontmatter } from '@codemirror/lang-yaml'
import { tags as t } from '@lezer/highlight'
import type { Extension } from '@codemirror/state'

/**
 * Quiet highlighting for prose: structure (headings, marks, links) gets
 * weight or a muted tone, markup (frontmatter, JSX tags, code) steps back
 * so the words stand out. Colors are the app's own, not a code theme.
 */
const proseHighlight = HighlightStyle.define([
  { tag: t.heading1, fontWeight: '800', fontSize: '1.78em', lineHeight: '1.2', letterSpacing: '-.045em' },
  { tag: t.heading2, fontWeight: '750', fontSize: '1.3em', letterSpacing: '-.025em' },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.link, color: 'var(--color-accent)' },
  { tag: t.url, color: 'var(--color-accent)', textDecoration: 'underline' },
  { tag: t.quote, color: 'var(--color-muted)', fontStyle: 'italic' },
  { tag: t.monospace, background: 'var(--color-wash)', borderRadius: '3px' },
  { tag: [t.processingInstruction, t.contentSeparator, t.labelName], color: 'var(--color-faint)' },
  // JSX and HTML tags, parsed by the HTML grammar inside markdown.
  { tag: [t.angleBracket, t.tagName], color: 'var(--color-accent-deep)' },
  { tag: t.attributeName, color: 'var(--color-attr)' },
  { tag: t.attributeValue, color: 'var(--color-string)' },
  // YAML frontmatter and code inside fences.
  { tag: t.propertyName, color: 'var(--color-muted)' },
  { tag: t.keyword, color: 'var(--color-accent-deep)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--color-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--color-caution)' },
  { tag: t.comment, color: 'var(--color-faint)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.definition(t.variableName)], color: 'var(--color-function)' },
  { tag: t.typeName, color: 'var(--color-caution)' },
])

/** Markdown with YAML frontmatter, fenced code in any language, and JSX/HTML tags. */
export function syntax(): Extension {
  return [
    yamlFrontmatter({ content: markdown({ base: markdownLanguage, codeLanguages: languages }) }),
    syntaxHighlighting(proseHighlight),
  ]
}
