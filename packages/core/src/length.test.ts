import { describe, expect, it } from 'vitest'
import { lengthGoal, lengthTarget, overTarget } from './length.js'

describe('lengthGoal', () => {
  it('tells a total to reach from a number of words to lose', () => {
    expect(lengthGoal('Cut to about 2,000 words')).toEqual({ to: 2000 })
    expect(lengthGoal('Make it a 1.5k-word piece')).toEqual({ to: 1500 })
    expect(lengthGoal('Help me cut my draft by 500 words')).toEqual({ by: 500 })
    expect(lengthGoal('trim about 300 words')).toEqual({ by: 300 })
    expect(lengthGoal('Get it 400 words shorter')).toEqual({ by: 400 })
  })

  it('ignores a request that names no number of words', () => {
    expect(lengthGoal('Give me 3 points on honesty')).toBeNull()
    expect(lengthGoal('Make it shorter')).toBeNull()
    expect(lengthGoal('')).toBeNull()
  })
})

describe('lengthTarget and overTarget', () => {
  it('counts a cut from the draft as it stood, and leaves room around the target', () => {
    expect(lengthTarget({ by: 500 }, 2500)).toBe(2000)
    expect(lengthTarget({ to: 2000 }, 2500)).toBe(2000)
    expect(overTarget(2100, 2000)).toBe(0) // within 5%
    expect(overTarget(2101, 2000)).toBe(101)
    expect(overTarget(1800, 2000)).toBe(0)
  })
})
