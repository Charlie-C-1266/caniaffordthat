import { describe, it, expect } from 'vitest'
import { spareCashGap, type SpareCashGapInput } from './gap'

// spareCashGap on its own. derive.test.ts and vehicle.test.ts pin it against
// real plans and their verdicts; these pin its rules, including the guard
// that keeps it from ever reaching a "Yes".

/** A "No" whose plan needs £2,150 take-home a month against £2,000. */
const input = (overrides: Partial<SpareCashGapInput> = {}): SpareCashGapInput => ({
  isAffordable: false,
  requiredTakeHomeMonthly: 2150,
  takeHome: 2000,
  essentials: 1200,
  regularSaving: 300,
  yardstick: { kind: 'plan', monthly: 650 },
  ...overrides,
})

describe('spareCashGap (#443)', () => {
  it('is the take-home the plan needs less the take-home there is', () => {
    expect(spareCashGap(input())).toEqual({
      monthly: 150,
      yardstick: { kind: 'plan', monthly: 650 },
      overCommitted: 0,
      essentials: 1200,
      regularSaving: 300,
      requiredTakeHomeMonthly: 2150,
    })
  })

  it('works to the penny, so noise never makes a gap and pennies are kept', () => {
    expect(spareCashGap(input({ requiredTakeHomeMonthly: 2000.01 }))?.monthly).toBe(0.01)
    expect(spareCashGap(input({ requiredTakeHomeMonthly: 2123.456 }))?.monthly).toBe(123.46)
    // A hair over, from adding pence in floating point, is no gap at all.
    expect(spareCashGap(input({ requiredTakeHomeMonthly: 1999.99 + 0.01 + 1e-12 }))).toBeNull()
  })

  it('is null for a "Yes", whatever the figures say', () => {
    expect(spareCashGap(input({ isAffordable: true }))).toBeNull()
  })

  it('is null when no extra spare cash would change the verdict', () => {
    expect(spareCashGap(input({ requiredTakeHomeMonthly: null }))).toBeNull()
  })

  it('is null when the take-home there is already covers the plan', () => {
    expect(spareCashGap(input({ requiredTakeHomeMonthly: 2000 }))).toBeNull()
    expect(spareCashGap(input({ requiredTakeHomeMonthly: 1500 }))).toBeNull()
  })

  it('says how much of the gap only brings spare cash back to £0', () => {
    // £1,500 + £600 committed against £2,000 is £100 over before the plan's £650.
    const gap = spareCashGap(input({ essentials: 1500, regularSaving: 600, requiredTakeHomeMonthly: 2750 }))
    expect(gap?.monthly).toBe(750)
    expect(gap?.overCommitted).toBe(100)
  })

  it('carries the yardstick it is given', () => {
    const yardstick = { kind: 'withinCap', ratePct: 40, capMonths: 60 } as const
    expect(spareCashGap(input({ yardstick }))?.yardstick).toEqual(yardstick)
  })
})
