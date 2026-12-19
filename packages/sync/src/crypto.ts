/**
 * Everything that leaves a machine is sealed here first. One secret, made on
 * the first machine and carried to the others in the setup code, gives two
 * keys: one encrypts (AES-256-GCM), one names documents (HMAC-SHA256), so the
 * server sees neither the words nor which file a document belongs to.
 * WebCrypto only, which the desktop app's webview and Node both have.
 */

export interface SyncKeys {
  /** Encrypts and decrypts every chunk and snapshot. */
  seal: CryptoKey
  /** Turns a file's identity into the document id the server files it under. */
  name: CryptoKey
}

const enc = new TextEncoder()
const NONCE = 12

/** 32 random bytes: the writer's sync secret. */
export const newSecret = (): Uint8Array => crypto.getRandomValues(new Uint8Array(32))

export async function deriveKeys(secret: Uint8Array): Promise<SyncKeys> {
  if (secret.length !== 32) throw new Error('A sync secret is 32 bytes.')
  const base = await crypto.subtle.importKey('raw', bytes(secret), 'HKDF', false, ['deriveKey'])
  const info = (label: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('stet-sync-v1'), info: enc.encode(label) })
  const [seal, name] = await Promise.all([
    crypto.subtle.deriveKey(info('seal'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    crypto.subtle.deriveKey(info('name'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']),
  ])
  return { seal, name }
}

/** The id a file's document has on every machine, and that tells the server nothing about the file. */
export async function docId(keys: SyncKeys, identity: string): Promise<string> {
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', keys.name, enc.encode(identity)))
  return toBase64Url(mac.slice(0, 24))
}

/** Encrypts `data` for document `doc`: a fresh nonce, then the ciphertext, base64. Bound to `doc`, so a chunk moved to another document fails to open. */
export async function seal(keys: SyncKeys, doc: string, data: Uint8Array): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(NONCE))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(doc) }, keys.seal, bytes(data)))
  const out = new Uint8Array(NONCE + ct.length)
  out.set(iv)
  out.set(ct, NONCE)
  return toBase64(out)
}

/** The inverse of `seal`. Throws on a wrong key, a tampered chunk, or one sealed for another document. */
export async function unseal(keys: SyncKeys, doc: string, sealed: string): Promise<Uint8Array> {
  const raw = fromBase64(sealed)
  const iv = raw.slice(0, NONCE)
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(doc) }, keys.seal, raw.slice(NONCE))
  return new Uint8Array(pt)
}

/** A copy backed by a plain ArrayBuffer, which WebCrypto's types insist on. */
const bytes = (u: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(u)

export function toBase64(u: Uint8Array): string {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}

export function fromBase64(s: string): Uint8Array {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export const toBase64Url = (u: Uint8Array): string => toBase64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export const fromBase64Url = (s: string): Uint8Array => fromBase64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
