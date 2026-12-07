import { describe, it, expect } from 'vitest'
import { tooltipShift, TOOLTIP_VIEWPORT_GUTTER } from './tooltipShift'

// #345: InfoHint's tooltip is centred on its "?" button and used to run off
// either edge of a phone screen. These pin the arithmetic that slides it back
// inside; e2e/info-hint-viewport.spec.ts checks the result in a real browser.

/** Where a tooltip starting `shift` px from its centred position would put its left edge. */
const leftEdge = (anchorCentre: number, tooltipWidth: number, shift: number) => anchorCentre - tooltipWidth / 2 + shift

describe('tooltipShift', () => {
  it('keeps a 16px gutter', () => {
    expect(TOOLTIP_VIEWPORT_GUTTER).toBe(16)
  })

  it('leaves a tooltip centred when its button is in the middle of the viewport', () => {
    expect(tooltipShift({ anchorCentre: 640, tooltipWidth: 260, viewportWidth: 1280 })).toBe(0)
    expect(tooltipShift({ anchorCentre: 195, tooltipWidth: 260, viewportWidth: 390 })).toBe(0)
  })

  it('moves a tooltip right, to the gutter, when its button is at the far left', () => {
    // The "Regular saving & investing" case: a "?" about 99px in from the
    // left of a 320px screen centres a 260px tooltip at x = −31.
    const shift = tooltipShift({ anchorCentre: 99, tooltipWidth: 260, viewportWidth: 320 })
    expect(shift).toBe(47)
    expect(leftEdge(99, 260, shift)).toBe(16)
  })

  it('moves a tooltip left, to the gutter, when its button is at the far right', () => {
    // The PCP final-payment case: centred, the tooltip's right edge sat at 398px.
    const shift = tooltipShift({ anchorCentre: 268, tooltipWidth: 260, viewportWidth: 360 })
    expect(shift).toBe(-54)
    expect(leftEdge(268, 260, shift) + 260).toBe(360 - 16)
  })

  it('leaves a narrow tooltip centred even near an edge, when it fits as it is', () => {
    // Half the tooltip (40px) is less than the button's offset from either
    // edge less the gutter, so there is nothing to correct.
    expect(tooltipShift({ anchorCentre: 60, tooltipWidth: 80, viewportWidth: 320 })).toBe(0)
    expect(tooltipShift({ anchorCentre: 260, tooltipWidth: 80, viewportWidth: 320 })).toBe(0)
  })

  it('stops exactly at the gutter rather than short of it or past it', () => {
    // Centred, this tooltip's left edge would be at exactly 16px.
    expect(tooltipShift({ anchorCentre: 146, tooltipWidth: 260, viewportWidth: 320 })).toBe(0)
    // One pixel further left and it moves by that one pixel.
    expect(tooltipShift({ anchorCentre: 145, tooltipWidth: 260, viewportWidth: 320 })).toBe(1)
  })

  it('fits a capped tooltip exactly between the gutters on a viewport narrower than 260 + 32px', () => {
    // At 280px the CSS cap makes the tooltip 280 − 32 = 248px wide, which only
    // fits flush against both gutters, wherever the button is.
    for (const anchorCentre of [20, 140, 260]) {
      const shift = tooltipShift({ anchorCentre, tooltipWidth: 248, viewportWidth: 280 })
      expect(leftEdge(anchorCentre, 248, shift)).toBe(16)
    }
  })

  it('keeps the start of the text on screen when the tooltip cannot fit at all', () => {
    // Not reachable with the CSS width cap in place, but if it ever were, the
    // left edge wins: overflow on the right can at least be scrolled to.
    const shift = tooltipShift({ anchorCentre: 250, tooltipWidth: 260, viewportWidth: 200 })
    expect(leftEdge(250, 260, shift)).toBe(16)
  })
})
