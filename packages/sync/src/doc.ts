/**
 * A file's synced document: a flat map of entities (one note, one point, one
 * message, the brief…), each an opaque JSON string, plus the draft's text.
 * Entities merge by key, so two machines adding notes or messages both keep
 * theirs, and the same entity changed on both ends as one of them. The text
 * is Automerge text, so edits made on two machines merge character by
 * character. Entities sit at the root, never under a shared map, because two
 * machines creating the same map at once would each make their own and lose
 * one.
 */
import * as A from '@automerge/automerge/slim'

let ready: Promise<void> | null = null

/** Loads Automerge's WebAssembly once. Only a machine that syncs pays for it. */
export function initSync(): Promise<void> {
  ready ??= import('@automerge/automerge/automerge.wasm.base64').then(({ automergeWasmBase64 }) => A.initializeBase64Wasm(automergeWasmBase64))
  return ready
}

/** Where the draft's text lives in the document; no entity key starts with "$". */
const TEXT = '$text'

type Shape = Record<string, A.ImmutableString | string>

export type Entities = Record<string, string>

export class SyncDoc {
  private constructor(private doc: A.Doc<Shape>) {}

  static create(): SyncDoc {
    return new SyncDoc(A.init<Shape>())
  }

  static load(data: Uint8Array): SyncDoc {
    return new SyncDoc(A.load<Shape>(data))
  }

  entities(): Entities {
    const out: Entities = {}
    for (const [k, v] of Object.entries(this.doc)) if (k !== TEXT && v instanceof A.ImmutableString) out[k] = v.val
    return out
  }

  /** The draft's text, or null when no machine has written it. */
  text(): string | null {
    const t = this.doc[TEXT]
    return typeof t === 'string' ? t : null
  }

  /**
   * Records what changed from `before` to `after`: keys whose value changed
   * or appeared are set, keys gone from `after` are removed. Keys in neither
   * (another machine's, arrived since `before`) are left alone. With `text`,
   * the draft becomes it. True when anything changed.
   */
  write(before: Entities, after: Entities, text?: string | null): boolean {
    const set = Object.entries(after).filter(([k, v]) => before[k] !== v && this.entity(k) !== v)
    const gone = Object.keys(before).filter((k) => !(k in after) && k in this.doc)
    const retext = typeof text === 'string' && text !== this.text()
    if (!set.length && !gone.length && !retext) return false
    this.doc = A.change(this.doc, (d) => {
      for (const [k, v] of set) d[k] = new A.ImmutableString(v)
      for (const k of gone) delete d[k]
      if (retext) {
        if (typeof d[TEXT] === 'string') A.updateText(d, [TEXT], text)
        else d[TEXT] = text
      }
    })
    return true
  }

  private entity(k: string): string | undefined {
    const v = this.doc[k]
    return v instanceof A.ImmutableString ? v.val : undefined
  }

  /** Brings in changes saved elsewhere (`save` or `saveSince` output). True when this document changed. */
  apply(data: Uint8Array): boolean {
    const before = A.getHeads(this.doc).join()
    this.doc = A.loadIncremental(this.doc, data)
    return A.getHeads(this.doc).join() !== before
  }

  heads(): string[] {
    return A.getHeads(this.doc)
  }

  save(): Uint8Array {
    return A.save(this.doc)
  }

  /** The changes this document has that a document at `heads` lacks. */
  since(heads: string[]): Uint8Array {
    return A.saveSince(this.doc, heads)
  }
}
