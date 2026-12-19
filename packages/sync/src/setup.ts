import { fromBase64Url, toBase64Url } from './crypto.js'

/** What a machine needs to sync: where the server is, its access token, and the writer's secret. */
export interface SyncSetup {
  url: string
  token: string
  /** 32 bytes, base64url. */
  secret: string
}

const PREFIX = 'stet-sync:'

/** One line to paste on the next machine. It holds the secret, so it is shown only on a machine already syncing. */
export const encodeSetup = (s: SyncSetup): string => PREFIX + toBase64Url(new TextEncoder().encode(JSON.stringify([s.url, s.token, s.secret])))

export function decodeSetup(code: string): SyncSetup {
  const text = code.trim()
  if (!text.startsWith(PREFIX)) throw new Error('That is not a Stet setup code. Copy it from Settings ▸ Sync on a machine that already syncs.')
  try {
    const [url, token, secret] = JSON.parse(new TextDecoder().decode(fromBase64Url(text.slice(PREFIX.length)))) as unknown[]
    if (typeof url !== 'string' || typeof token !== 'string' || typeof secret !== 'string' || fromBase64Url(secret).length !== 32) throw new Error()
    return { url: normalizeUrl(url), token, secret }
  } catch {
    throw new Error('That setup code is cut short or garbled. Copy it again, whole.')
  }
}

/** A server address as typed: scheme added when missing, trailing slashes dropped. */
export function normalizeUrl(url: string): string {
  const t = url.trim().replace(/\/+$/, '')
  return /^https?:\/\//i.test(t) ? t : `https://${t}`
}
