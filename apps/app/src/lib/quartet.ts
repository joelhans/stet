export const looks = ['Inky', 'Glass', 'Rubber hose', 'Siren', 'Noir', 'Celestial', 'Sleepy', 'Dots only'] as const
export type Look = (typeof looks)[number]

// The drawing can change without changing who's wearing it. Each reader
// has their own build, pupil size, reaction time and blink interval.
export const personalities = {
  Pip:   { width: .91, height: 1.08, pupil: .86, lag: 0, blink: 3220 },
  Scout: { width: .96, height: 1.14, pupil: 1.08, lag: 24, blink: 4110 },
  Dot:   { width: .87, height: .88, pupil: 1.14, lag: 46, blink: 2740 },
  Kit:   { width: 1, height: .96, pupil: .92, lag: 72, blink: 4650 },
  Lou:   { width: .99, height: 1.07, pupil: 1.12, lag: 100, blink: 3820 },
  Moss:  { width: 1, height: .81, pupil: .96, lag: 121, blink: 5230 },
  Finn:  { width: .86, height: 1.16, pupil: .94, lag: 148, blink: 3590 },
  Bea:   { width: .94, height: .93, pupil: .8, lag: 174, blink: 4930 },
}
type Name = keyof typeof personalities
const names = Object.keys(personalities) as Name[]

interface Reader {
  name: Name
  look: Look
  locked: boolean
}
export type Quartet = readonly Reader[]

/** Draw without replacement. Even the last unlocked seat gets a change. */
export function shuffleQuartet(value: Quartet = []): Quartet {
  const taken = new Set(value.filter(r => r.locked).map(r => r.name))
  return Array.from({ length: 4 }, (_, i) => {
    const reader = value[i]
    if (reader?.locked) return reader
    const pool = names.filter(name => name !== reader?.name && !taken.has(name))
    const name = pool[Math.floor(Math.random() * pool.length)]!
    taken.add(name)
    return { name, look: reader?.look ?? 'Inky', locked: false }
  })
}

export function newQuartet(): Quartet {
  return shuffleQuartet()
}

export function dressQuartet(value: Quartet, look: Look): Quartet {
  return value.map(reader => reader.locked ? reader : { ...reader, look })
}

export function readQuartet(value: unknown): Quartet {
  if (!Array.isArray(value) || value.length !== 4) return newQuartet()
  const readers: Reader[] = []
  for (const reader of value) {
    if (!reader || !names.includes(reader.name) || !looks.includes(reader.look) ||
      typeof reader.locked !== 'boolean' || readers.some(r => r.name === reader.name)) return newQuartet()
    readers.push({ name: reader.name, look: reader.look, locked: reader.locked })
  }
  return readers
}
