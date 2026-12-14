import { EditorState } from '@codemirror/state'
import { expect, it } from 'vitest'
import { hereOf, passagesOf, readingExtension, setHere } from './reading.js'

const spots = [
  { quote: 'First', anchor: { from: 0, to: 5 } },
  { quote: 'Last', anchor: { from: 7, to: 11 } },
]
const state = EditorState.create({ doc: 'First\n\nLast', extensions: readingExtension() })
  .update({ effects: setHere.of({ spots, at: 0 }) }).state

it('follows typing in the second passage without replacing the first quote', () => {
  const edited = state.update({ changes: { from: 11, insert: '!' }, userEvent: 'input.type' }).state
  expect(hereOf(edited)).toEqual({ from: 7, to: 12 })
  expect(passagesOf(edited)?.spots.map((s) => s.quote)).toEqual(['First', 'Last!'])
})

it('keeps passage numbers through replacement and undo', () => {
  const changed = state.update({ changes: { from: 0, to: 11, insert: 'Last' } }).state
  expect(passagesOf(changed)?.spots.map((s) => s.anchor)).toEqual([null, { from: 0, to: 4 }])
  const restored = changed.update({ changes: { from: 0, to: 4, insert: state.doc } }).state
  expect(hereOf(restored)).toEqual(spots[0]!.anchor)
  expect(passagesOf(restored)?.spots).toEqual(spots)
})
