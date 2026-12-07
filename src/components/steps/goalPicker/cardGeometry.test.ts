import { describe, it, expect } from 'vitest'
import { MAX_VISIBLE_OFFSET, cardGeometry, cardReach, cardScale, isHiddenOffset } from './cardGeometry'

// GoalCard.test.tsx reads the geometry back off a rendered card's style. What
// is pinned here is the arithmetic that has no style to read: how many cards
// either side of centre fit wholly inside the stage (#386), which decides
// which cards Tab can land on.

// index.css's two carousel geometries: the design's 250px card stepped 268px,
// and the 200px / 132px one below 600px.
const WIDE = { cardWidth: 250, stepX: 268 }
const NARROW = { cardWidth: 200, stepX: 132 }

/** The furthest a card `k` places out reaches from the stage's centre. */
const extent = ({ cardWidth, stepX }: { cardWidth: number; stepX: number }, k: number) => k * stepX + (cardWidth * cardScale(k)) / 2

describe('cardScale', () => {
  it('shrinks by 0.13 a place and floors at 0.7', () => {
    expect([0, 1, 2, 3, 8].map(cardScale)).toEqual([1, 0.87, 0.74, 0.7, 0.7])
  })
})

describe('isHiddenOffset', () => {
  it('hides exactly the offsets past MAX_VISIBLE_OFFSET, either side', () => {
    expect([-4, -3, -2, -1, 0, 1, 2, 3, 4].filter(isHiddenOffset)).toEqual([-4, -3, 3, 4])
    expect(MAX_VISIBLE_OFFSET).toBe(2)
  })

  it('agrees with the faded-out styling', () => {
    for (const offset of [-4, -3, -2, -1, 0, 1, 2, 3, 4]) {
      expect(cardGeometry(offset).opacity === 0).toBe(isHiddenOffset(offset))
    }
  })
})

describe('cardReach', () => {
  it.each([
    // Measured stage widths: the step panel's gutters come off the viewport.
    ['a 320px phone', 278, NARROW, 0],
    ['a 390px phone', 348, NARROW, 0],
    ['a 600px window, the narrow geometry at its widest', 520, NARROW, 1],
    ['a 601px window, the wide geometry at its narrowest', 521, WIDE, 0],
    ['a 1280px window', 1200, WIDE, 1],
    ['a 1440px window', 1360, WIDE, 2],
  ])('fits %s (a %ipx stage) to the right number of cards', (_name, stage, geometry, reach) => {
    expect(cardReach(stage, geometry.cardWidth, geometry.stepX)).toBe(reach)
  })

  it('counts a card whose edge lands exactly on the stage edge as fitting', () => {
    const exact = 2 * extent(WIDE, 1)

    expect(cardReach(exact, WIDE.cardWidth, WIDE.stepX)).toBe(1)
    expect(cardReach(exact - 0.5, WIDE.cardWidth, WIDE.stepX)).toBe(0)
  })

  it('never reaches past the visible band, however wide the stage', () => {
    expect(cardReach(100_000, WIDE.cardWidth, WIDE.stepX)).toBe(MAX_VISIBLE_OFFSET)
  })

  it('never goes below the focused card, however narrow the stage', () => {
    expect(cardReach(0, WIDE.cardWidth, WIDE.stepX)).toBe(0)
  })

  it.each([
    ['the stage width', [Number.NaN, 250, 268]],
    ['the card width', [1200, Number.NaN, 268]],
    ['the step', [1200, 250, Number.NaN]],
  ] as const)('falls back to the focused card alone when %s is not a number yet', (_name, [stage, width, step]) => {
    expect(cardReach(stage, width, step)).toBe(0)
  })
})
