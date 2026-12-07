import { describe, it, expect } from 'vitest'
import { budgetBreakdown } from './budgetSplit'
import { spareCashOf } from './budget'
import { DEFAULT_STATE } from '../state/defaults'
import type { CalculatorState } from '../state/types'

function makeState(overrides: Partial<CalculatorState>): CalculatorState {
  return { ...DEFAULT_STATE, ...overrides }
}

/** Asserts every numeric field of a breakdown is finite — no NaN or Infinity. */
function expectAllNumericFieldsFinite(breakdown: object): void {
  const numericEntries = Object.entries(breakdown).filter((entry): entry is [string, number] => typeof entry[1] === 'number')
  for (const [key, value] of numericEntries) {
    expect(Number.isFinite(value), `${key} should be finite`).toBe(true)
  }
}

describe('budgetBreakdown', () => {
  it('lists only the non-zero essentials, in canonical order', () => {
    const b = budgetBreakdown(makeState({ takeHome: '2000', housing: '800', groceries: '300' }), 200)
    expect(b.essentials.map((line) => line.key)).toEqual(['housing', 'groceries'])
    expect(b.essentialsTotal).toBe(1100)
  })

  it('splits take-home into essentials, new cost and leftover when it fits', () => {
    // £2,000 take-home, £1,100 essentials -> £900 spare; £200 new cost fits.
    const b = budgetBreakdown(makeState({ takeHome: '2000', housing: '800', groceries: '300' }), 200)
    expect(b.spareCash).toBe(900)
    expect(b.newCostWithin).toBe(200)
    expect(b.newCostOver).toBe(0)
    expect(b.leftover).toBe(700)
    expect(b.overBudget).toBe(false)
    // The arcs sum to the ring, and the ring is take-home when it fits.
    expect(b.ringTotal).toBe(2000)
    expect(b.essentialsTotal + b.newCostWithin + b.newCostOver + b.leftover).toBe(b.ringTotal)
  })

  it('splits the new cost into the part that fits and the overspend when it does not', () => {
    // £900 spare cash, £1,200 new cost -> £900 fits, £300 over, no leftover.
    const b = budgetBreakdown(makeState({ takeHome: '2000', housing: '800', groceries: '300' }), 1200)
    expect(b.spareCash).toBe(900)
    expect(b.newCostWithin).toBe(900)
    expect(b.newCostOver).toBe(300)
    expect(b.leftover).toBe(0)
    expect(b.overBudget).toBe(true)
    // Over budget: the ring grows past take-home to the total committed.
    expect(b.ringTotal).toBe(2300)
    expect(b.essentialsTotal + b.newCostWithin + b.newCostOver + b.leftover).toBe(b.ringTotal)
  })

  it('reports the new cost as a share of take-home pay', () => {
    const b = budgetBreakdown(makeState({ takeHome: '2000' }), 500)
    expect(b.shareOfTakeHome).toBeCloseTo(0.25, 6)
  })

  it('guards the take-home share when take-home is zero — no NaN or Infinity anywhere', () => {
    // The app's derive layer gates on takeHome > 0 before calling this, but
    // budgetBreakdown is independently exported, so the takeHome === 0 guard
    // on shareOfTakeHome deserves its own coverage.
    const b = budgetBreakdown(makeState({ takeHome: '0', housing: '800' }), 500)
    expect(b.takeHome).toBe(0)
    expect(b.shareOfTakeHome).toBe(0)
    expectAllNumericFieldsFinite(b)
  })

  it('treats a blank or negative take-home the same as zero', () => {
    for (const takeHome of ['', '-2000']) {
      const b = budgetBreakdown(makeState({ takeHome }), 500)
      expect(b.takeHome).toBe(0)
      expect(b.shareOfTakeHome).toBe(0)
      expect(b.spareCash).toBe(0)
      expectAllNumericFieldsFinite(b)
    }
  })
})

describe("budgetBreakdown measures against the verdict's spare cash, to the penny (#417)", () => {
  /** #417's repro budget: £2,500 take-home less £900.10, £120.30 and £200.20 saving. */
  const repro = makeState({ takeHome: '2500', housing: '900.10', utilities: '120.30', savingsMonthly: '200.20' })

  it("reads the repro's spare cash exactly as spareCashOf does, and draws nothing over", () => {
    // Subtracted one at a time this is 1279.3999999999999; spareCashOf's
    // `takeHome - (essentials + saving)` is 1279.4.
    expect(2500 - (900.1 + 120.3) - 200.2).toBe(1279.3999999999999)
    const b = budgetBreakdown(repro, spareCashOf(repro))
    expect(b.spareCash).toBe(spareCashOf(repro))
    expect(b.overBudget).toBe(false)
    expect(b.newCostOver).toBe(0)
    expect(b.newCostWithin).toBe(b.newCost)
  })

  it('never calls a cost equal to spare cash over budget, across a grid of pence outgoings', () => {
    const pence = ['0.10', '0.20', '0.30', '0.01', '0.99', '0.07', '0.45']
    for (const takeHome of ['1500', '2500.33', '3345.6']) {
      for (const a of pence) {
        for (const b of pence) {
          for (const saving of ['', ...pence]) {
            // e.g. £900.10 housing, £120.30 utilities, £0.30 groceries, £0.99 saving.
            const state = makeState({
              takeHome,
              housing: `900${a.slice(1)}`,
              utilities: `120${b.slice(1)}`,
              groceries: b,
              savingsMonthly: saving,
            })
            const breakdown = budgetBreakdown(state, spareCashOf(state))
            expect(breakdown.overBudget, `${takeHome} less ${a}, ${b}, ${saving}`).toBe(false)
            expect(breakdown.newCostOver).toBe(0)
          }
        }
      }
    }
  })

  it('still calls a penny over spare cash over, and a penny under within', () => {
    const over = budgetBreakdown(repro, 1279.41)
    expect(over.overBudget).toBe(true)
    expect(over.newCostOver).toBeCloseTo(0.01, 9)
    expect(over.newCostWithin).toBe(over.spareCash)
    expect(over.leftover).toBe(0)

    const under = budgetBreakdown(repro, 1279.39)
    expect(under.overBudget).toBe(false)
    expect(under.newCostOver).toBe(0)
    expect(under.leftover).toBeCloseTo(0.01, 9)
  })

  it('handles £0 of spare cash, and outgoings above take-home', () => {
    const none = budgetBreakdown(makeState({ takeHome: '1000', housing: '1000' }), 0)
    expect(none.spareCash).toBe(0)
    expect(none.overBudget).toBe(false)
    expect(none.leftover).toBe(0)

    const overCommitted = budgetBreakdown(makeState({ takeHome: '1000', housing: '1200.50' }), 50)
    expect(overCommitted.spareCash).toBe(0)
    expect(overCommitted.overBudget).toBe(true)
    expect(overCommitted.newCostOver).toBe(50)
    expect(overCommitted.newCostWithin).toBe(0)
  })
})
