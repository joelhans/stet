import { describe, expect, it } from 'vitest'
import { decodeSetup, deriveKeys, docId, encodeSetup, fromBase64, newSecret, seal, toBase64, toBase64Url, unseal } from './index.js'

describe('sealing', () => {
  it('opens only with the same secret, for the same document, untouched', async () => {
    const secret = newSecret()
    const keys = await deriveKeys(secret)
    const words = new TextEncoder().encode('Why I made Stet')
    const sealed = await seal(keys, 'doc-a', words)
    expect(new TextDecoder().decode(await unseal(await deriveKeys(secret), 'doc-a', sealed))).toBe('Why I made Stet')
    await expect(unseal(keys, 'doc-b', sealed)).rejects.toThrow()
    await expect(unseal(await deriveKeys(newSecret()), 'doc-a', sealed)).rejects.toThrow()
    const raw = fromBase64(sealed)
    raw[raw.length - 1]! ^= 1
    await expect(unseal(keys, 'doc-a', toBase64(raw))).rejects.toThrow()
    // A fresh nonce each time: the same words never seal the same way twice.
    expect(await seal(keys, 'doc-a', words)).not.toBe(sealed)
  })

  it('names a file the same on every machine with the secret, and differently without it', async () => {
    const secret = newSecret()
    const id = 'github.com/ngrok/frontend#412:blog/why-stet.mdx'
    const named = await docId(await deriveKeys(secret), id)
    expect(await docId(await deriveKeys(secret), id)).toBe(named)
    expect(await docId(await deriveKeys(newSecret()), id)).not.toBe(named)
    expect(named).toMatch(/^[A-Za-z0-9_-]{32}$/)
  })
})

describe('setup codes', () => {
  it('carry the server, token and secret to the next machine', () => {
    const setup = { url: 'https://sync.example.com', token: 't0ken-with-symbols/+=', secret: toBase64Url(newSecret()) }
    expect(decodeSetup(`  ${encodeSetup(setup)}\n`)).toEqual(setup)
  })

  it('say what is wrong with one that is not whole', () => {
    expect(() => decodeSetup('hello')).toThrow(/not a Stet setup code/)
    expect(() => decodeSetup(encodeSetup({ url: 'https://x', token: 't', secret: toBase64Url(newSecret()) }).slice(0, 40))).toThrow(/cut short/)
  })
})
