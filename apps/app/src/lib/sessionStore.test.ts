import { expect, it, vi } from 'vitest'
import { platform } from '../platform/index.js'
import { currentPoint, loadSession, newPass, nextPlanned, saveSession, type ShapePass } from './sessionStore.js'

vi.mock('../platform/index.js', () => ({ platform: { store: new Map<string, string>() } }))

it('remembers Write separately from the last reader step, per file', async () => {
  await platform.store.set('session:old', JSON.stringify({ passes: [newPass()], depth: 'shape' }))
  const old = (await loadSession('old', ''))!
  expect(old.cardOpen).toBe(false)
  await saveSession('writing', { ...old, depth: 'line', cardOpen: false })
  await saveSession('editing', { ...old, depth: 'line', cardOpen: true })
  await saveSession('shaping', { ...old, depth: 'shape', cardOpen: true })
  expect(await loadSession('writing', '')).toMatchObject({ depth: 'line', cardOpen: false })
  expect(await loadSession('editing', '')).toMatchObject({ depth: 'line', cardOpen: true })
  expect(await loadSession('shaping', '')).toMatchObject({ depth: 'shape', cardOpen: true })
})

it('continues the plan in order before returning to unfinished work in a skipped pass', () => {
  const first: ShapePass = { ...newPass('Hook'), plan: 'a', current: 'done', points: [
    { id: 'done', status: 'done', text: 'Start later.', spots: [] },
    { id: 'left', status: 'open', text: 'Show the cost.', spots: [] },
  ] }
  const second = { ...newPass('Body'), plan: 'a' }
  const third = { ...first, id: 'third' }
  const passes = [{ ...first, plan: 'b' }, first, second, third]
  expect(nextPlanned(second, passes)).toBe(third)
  expect(nextPlanned(third, passes)).toBe(first)
  expect(currentPoint(first)?.id).toBe('left')
  expect(nextPlanned(second, [second])).toBeUndefined()
})

it('recovers old rewrite conversations once without mixing in point threads or earlier drafts', async () => {
  const pass = newPass()
  const talk = [{ role: 'writer', text: 'Use the review.' }]
  const rewrite = [
    { role: 'writer', text: 'Keep the example.', about: { draft: 2, quote: 'Old example' } },
    { role: 'reader', text: 'Keep it in the opening.' },
  ]
  const point = [{ role: 'writer', text: 'Done.' }]
  const drafts = [{ n: 2, text: 'Old example', discussions: { 'piece:old': point } }]
  await platform.store.set('session:post', JSON.stringify({
    passes: [pass], drafts, discussions: { talk, [`piece:${pass.id}`]: rewrite, point },
  }))
  const session = (await loadSession('post', ''))!
  expect(session.discussions).toEqual({ talk: [...talk, ...rewrite], point })
  expect(session.drafts).toEqual(drafts)
  await saveSession('post', session)
  expect((await loadSession('post', ''))?.discussions).toEqual(session.discussions)
})
