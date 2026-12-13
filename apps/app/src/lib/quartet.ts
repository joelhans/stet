import { READERS, type ReaderName } from '@stet/core'

export const looks = ['Inky', 'Glass', 'Rubber hose', 'Siren', 'Noir', 'Celestial', 'Sleepy', 'Dots only'] as const
export type Look = (typeof looks)[number]
export type Quartet = readonly { name: ReaderName; look: Look; locked: boolean }[]

export const personalities = {
  Moss: { width: 1, height: .86, pupil: .96, lag: 164, blink: 5230, look: 'Sleepy', about: 'Wants to know what makes you so sure. Loves a good example.' },
  Pip: { width: .91, height: 1.08, pupil: .86, lag: 0, blink: 3220, look: 'Celestial', about: 'Finds the surprising idea tucked away in a passing remark.' },
  Lou: { width: .99, height: 1.07, pupil: 1.12, lag: 100, blink: 3820, look: 'Inky', about: 'Listens for the person behind the words and how the story feels.' },
  Kit: { width: 1, height: .96, pupil: .92, lag: 35, blink: 2740, look: 'Noir', about: 'Hates to be kept waiting. Notices when you’ve already made your point.' },
} as const

export function newQuartet(): Quartet {
  return READERS.map(name => ({ name, look: personalities[name].look, locked: false }))
}

export function shuffleQuartet(value: Quartet): Quartet {
  return value.map(reader => {
    if (reader.locked) return reader
    const choices = looks.filter(look => look !== reader.look && look !== 'Dots only')
    return { ...reader, look: choices[Math.floor(Math.random() * choices.length)]! }
  })
}

export function dressQuartet(value: Quartet, look: Look): Quartet {
  return value.map(reader => reader.locked ? reader : { ...reader, look })
}

export function readQuartet(value: unknown): Quartet {
  if (!Array.isArray(value) || value.length !== READERS.length) return newQuartet()
  const names = new Set<string>()
  for (const r of value) {
    if (!r || ![...READERS, 'Scout', 'Dot', 'Finn', 'Bea'].includes(r.name) || names.has(r.name) ||
      !looks.includes(r.look) || typeof r.locked !== 'boolean') return newQuartet()
    names.add(r.name)
  }
  // Retired readers give their seats to missing members, keeping every look and lock in place.
  const missing = READERS.filter(name => !names.has(name))
  return value.map(({ name, look, locked }) => ({ name: READERS.includes(name) ? name : missing.shift()!, look, locked }))
}
