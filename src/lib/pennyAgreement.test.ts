import { describe, it, expect } from 'vitest'
import { deriveResult } from './derive'
import { deriveVehicleResult } from './vehicle'
import { salaryFlip, currentPayOf } from './reverse'
import { payProfileOf, takeHomeFor } from './payProfile'
import { monthlyTakeHomeFromGross } from './salary'
import { hydrateStateFromUrl } from './urlState'
import { spareCashOf } from './budget'
import { CURRENT_TAX_YEAR } from './taxYears'
import { DEFAULT_STATE } from '../state/defaults'
import type { CalculatorState } from '../state/types'

// Floating-point noise in money sums once let the verdict, its sub-line, the
// budget donut, the month count and the salary flip each reach a different
// answer about the same money (#388, #390, #417, #418). These tests pin the
// issues' own repros and check that every reading agrees, in the standard and
// vehicle flows alike.

function makeState(overrides: Partial<CalculatorState>): CalculatorState {
  return { ...DEFAULT_STATE, ...overrides }
}

/** A car-flow state with every running cost zeroed, so the total monthly cost is just the finance payment unless a test adds some. */
function carState(overrides: Partial<CalculatorState>): CalculatorState {
  return makeState({
    goalId: 'car',
    mode: 'monthly',
    vehicleMethod: 'loan',
    savings: '0',
    annualMiles: '0',
    mpg: '0',
    fuelPencePerLitre: '0',
    maintenanceMonthly: '0',
    insuranceAnnual: '0',
    taxAnnual: '0',
    growth: 0,
    ...overrides,
  })
}

/** #388's link: £1,500.07 take-home less £900.07 housing is £600.00 spare cash, against £7,200 over 12 months. */
const EXACT_FIT_LINK = '?goalId=big&mode=monthly&itemPrice=7200&term=12&growth=0&takeHomeMode=takehome&takeHome=1500.07&housing=900.07'

describe('an exact fit built from pence is a fit (#388)', () => {
  it("reads the issue's link as Yes, not as £0 more than spare cash", () => {
    const state = hydrateStateFromUrl(EXACT_FIT_LINK)
    expect(spareCashOf(state)).toBe(599.9999999999999)
    const result = deriveResult(state)!
    expect(result.contribution).toBe(600)
    expect(result.fits).toBe(true)
    expect(result.isAffordable).toBe(true)
    expect(result.verdictText).toBe("Yes — it's within reach.")
    expect(result.verdictSub).not.toMatch(/more than your spare cash/)
    expect(result.budget.overBudget).toBe(false)
  })

  it('still says No a penny over', () => {
    const result = deriveResult(hydrateStateFromUrl(EXACT_FIT_LINK.replace('housing=900.07', 'housing=900.08')))!
    expect(result.isAffordable).toBe(false)
    expect(result.verdictText).toBe("No — that's a stretch.")
    expect(result.verdictSub).toBe('£600/month is £1 more than your spare cash.')
    expect(result.budget.overBudget).toBe(true)
  })

  it('fits a goal-date saving and a fixed monthly saving exactly too', () => {
    const budget = { takeHome: '1500.07', housing: '900.07', growth: 0 }
    const byDate = deriveResult(
      makeState({ goalId: 'holiday', mode: 'save', saveFlavor: 'goal', goalMonths: 12, itemPrice: '7200', ...budget }),
    )!
    expect(byDate.isAffordable).toBe(true)
    const fixed = deriveResult(
      makeState({
        goalId: 'holiday',
        mode: 'save',
        saveFlavor: 'duration',
        rateMode: 'amount',
        monthlyAmount: '600',
        itemPrice: '6000',
        ...budget,
      }),
    )!
    expect(fixed.fits).toBe(true)
    expect(fixed.isAffordable).toBe(true)
    expect(fixed.verdictText).toBe("Yes — it's within reach.")
  })

  it('fits the vehicle flow exactly, and a penny over does not', () => {
    const exact = deriveVehicleResult(carState({ itemPrice: '7200', term: 12, takeHome: '1500.07', housing: '900.07' }))!
    expect(exact.totalMonthly).toBe(600)
    expect(exact.isAffordable).toBe(true)
    expect(exact.verdictSub).not.toMatch(/more than your spare cash/)
    expect(exact.budget.overBudget).toBe(false)

    const over = deriveVehicleResult(carState({ itemPrice: '7200', term: 12, takeHome: '1500.07', housing: '900.08' }))!
    expect(over.isAffordable).toBe(false)
    expect(over.verdictSub).toMatch(/^£600\/month is £1 more than your spare cash\./)
    expect(over.budget.overBudget).toBe(true)
  })

  it('offers the pause hint when pausing the regular saving exactly closes the gap', () => {
    // £0.30 of regular saving leaves £599.70 spare, 30p short of £600 — but
    // in floating point the shortfall is 0.3000000000000682, a hair over the
    // 30p that pausing frees up.
    const result = deriveResult(hydrateStateFromUrl(`${EXACT_FIT_LINK}&savingsMonthly=0.30`))!
    expect(result.isAffordable).toBe(false)
    expect(result.verdictSub).toBe(
      '£600/month is £1 more than your spare cash. It would fit if you paused the £1/month you currently save.',
    )
  })
})

/** #390's links: 35% of £700 spare cash is £245 a month, stored as 244.99999999999997. */
const shareLink = (itemPrice: string) =>
  `?goalId=luxury&mode=save&saveFlavor=duration&itemPrice=${itemPrice}&takeHomeMode=takehome&takeHome=700&rateMode=percent&rate=35&growth=0`

describe('a share of spare cash finishes in the month it should (#390)', () => {
  it('saves £2,450 in 10 months, not 11', () => {
    const result = deriveResult(hydrateStateFromUrl(shareLink('2450')))!
    expect(result.contribution).toBe(244.99999999999997)
    expect(result.months).toBe(10)
    // The chart's final month is the headline's, and reads as the goal reached.
    const points = result.projection!.points
    expect(points).toHaveLength(11)
    expect(points[10].value).toBe(2450)
    expect(points[9].value).toBeLessThan(2450)
  })

  it('saves £14,700 in exactly 60 months, judged Yes, and the salary flip agrees', () => {
    const result = deriveResult(hydrateStateFromUrl(shareLink('14700')))!
    expect(result.months).toBe(60)
    expect(result.isAffordable).toBe(true)
    expect(result.verdictText).toBe("Yes — it's within reach.")
    expect(result.requiredTakeHomeMonthly).toBe(700)
    expect(salaryFlip(result.requiredTakeHomeMonthly!, { kind: 'takehome', takeHomeMonthly: 700 }).alreadyEnough).toBe(true)
  })

  it('takes 61 months, judged No, a penny above', () => {
    const result = deriveResult(hydrateStateFromUrl(shareLink('14700.01')))!
    expect(result.months).toBe(61)
    expect(result.isAffordable).toBe(false)
    expect(result.requiredTakeHomeMonthly).toBe(700.01)
    expect(salaryFlip(result.requiredTakeHomeMonthly!, { kind: 'takehome', takeHomeMonthly: 700 }).alreadyEnough).toBe(false)
  })
})

describe('the budget donut agrees with the verdict (#417)', () => {
  it("draws no over-spare-cash arc for the issue's repro", () => {
    const state = makeState({
      goalId: 'holiday',
      mode: 'save',
      saveFlavor: 'duration',
      rateMode: 'percent',
      rate: 100,
      itemPrice: '3000',
      takeHome: '2500',
      housing: '900.10',
      utilities: '120.30',
      savingsMonthly: '200.20',
      growth: 0,
    })
    const result = deriveResult(state)!
    expect(result.isAffordable).toBe(true)
    expect(result.budget.spareCash).toBe(spareCashOf(state))
    expect(result.budget.overBudget).toBe(false)
    expect(result.budget.newCostOver).toBe(0)
  })

  it('draws none in the vehicle flow either, when running costs equal spare cash', () => {
    // £2,000 − £1,000.00 − £0.30 − £100.10 = £899.60 of spare cash, all of it
    // taken by £10,795.20 a year of insurance.
    const state = carState({
      vehicleMethod: 'cash',
      itemPrice: '5000',
      savings: '5000',
      takeHome: '2000',
      housing: '1000.00',
      utilities: '0.30',
      savingsMonthly: '100.10',
      insuranceAnnual: '10795.20',
    })
    const result = deriveVehicleResult(state)!
    expect(result.isAffordable).toBe(true)
    expect(result.budget.overBudget).toBe(false)
    expect(result.budget.newCostOver).toBe(0)
  })
})

/** A salary-mode state: the take-home stored exactly as the Budget step stores it for `gross` under the state's pay profile. */
function salaryState(gross: number, overrides: Partial<CalculatorState>): CalculatorState {
  const base = makeState({ takeHomeMode: 'salary', grossSalary: String(gross), growth: 0, ...overrides })
  return { ...base, takeHome: takeHomeFor(String(gross), payProfileOf(base)) }
}

/** The salary flip for a result, read the way the result cards build it. */
function flipFor(state: CalculatorState, requiredTakeHomeMonthly: number | null) {
  return salaryFlip(requiredTakeHomeMonthly!, currentPayOf(state), CURRENT_TAX_YEAR, payProfileOf(state))
}

/**
 * Every plan flavour that commits a fixed £/month, each as a builder taking
 * the amount to commit over `months` months: the monthly commitment is
 * `amount / months`, so a penny of `amount` can be a third of a penny of
 * commitment.
 */
const fixedCommitments: [string, (amount: number, months: number) => Partial<CalculatorState>, boolean][] = [
  [
    'goal-date',
    (amount, months) => ({ goalId: 'holiday', mode: 'save', saveFlavor: 'goal', goalMonths: months, itemPrice: String(amount) }),
    false,
  ],
  ['finance', (amount, months) => ({ goalId: 'big', mode: 'monthly', term: months, itemPrice: String(amount) }), false],
  [
    'fixed-amount duration',
    (amount, months) => ({
      goalId: 'holiday',
      mode: 'save',
      saveFlavor: 'duration',
      rateMode: 'amount',
      monthlyAmount: String(amount / months),
      itemPrice: '1000',
    }),
    false,
  ],
  ['vehicle', (amount, months) => ({ term: months, itemPrice: String(amount) }), true],
]

/** True when the verdict and the salary flip agree for one plan. */
function agreeFor(gross: number, profile: Partial<CalculatorState>, plan: Partial<CalculatorState>, vehicle: boolean) {
  const state = vehicle ? salaryState(gross, { ...carState({}), ...profile, ...plan }) : salaryState(gross, { ...profile, ...plan })
  const result = vehicle ? deriveVehicleResult(state)! : deriveResult(state)!
  const flip = flipFor(state, result.requiredTakeHomeMonthly)
  return { result, flip, agree: flip.alreadyEnough === result.isAffordable }
}

/** The stored and exact monthly take-home for a gross, under the profile a state builds. */
function takeHomes(gross: number, profile: Partial<CalculatorState>) {
  const payProfile = payProfileOf(makeState(profile))
  return {
    stored: Number(takeHomeFor(String(gross), payProfile)),
    exact: monthlyTakeHomeFromGross(gross, CURRENT_TAX_YEAR, payProfile),
  }
}

/** The first gross from `from` up whose exact take-home sits on the given side of its stored figure by at least a third of a penny. */
function grossRounding(direction: 'down' | 'up', from: number, profile: Partial<CalculatorState> = {}): number {
  for (let gross = from; ; gross++) {
    const { stored, exact } = takeHomes(gross, profile)
    const gap = direction === 'down' ? exact - stored : stored - exact
    if (gap > 0.0034) return gross
  }
}

describe('the verdict and the salary flip read the same take-home (#418)', () => {
  it("agree on the issue's repro: £10,036.81 in 3 months on a £51,017 salary", () => {
    const { stored, exact } = takeHomes(51017, {})
    expect(stored).toBe(3345.6)
    expect(exact).toBeGreaterThan(3345.6033)
    const { flip, agree } = agreeFor(51017, {}, fixedCommitments[0][1](10036.81, 3), false)
    const result = deriveResult(salaryState(51017, fixedCommitments[0][1](10036.81, 3)))!
    expect(result.contribution).toBeCloseTo(3345.6033, 4)
    expect(agree).toBe(true)
    // A third of a penny over is no gap at all, to the penny.
    expect(result.isAffordable).toBe(true)
    expect(result.verdictSub).not.toMatch(/more than your spare cash/)
    expect(flip.alreadyEnough).toBe(true)
  })

  const profiles: [string, Partial<CalculatorState>, number][] = [
    ['no deductions', {}, 30000],
    [
      'a Plan 2 loan and a 5% salary-sacrifice pension',
      { studentPlan: 'plan2', pensionArrangement: 'sacrifice', pensionMode: 'percent', pensionPercent: 5 },
      40000,
    ],
    ['just under the personal allowance', {}, 12000],
    ['just over the personal allowance', {}, 12571],
  ]

  describe.each(profiles)('with %s', (_label, profile, from) => {
    describe.each(fixedCommitments)('on the %s path', (_path, plan, vehicle) => {
      it.each(['down', 'up'] as const)('agree either side of a salary whose take-home rounds %s', (direction) => {
        const gross = grossRounding(direction, from, profile)
        const { stored } = takeHomes(gross, profile)
        const pence = Math.round(stored * 100)
        // Three months, so a penny of the amount is a third of a penny a month:
        // exactly the stored take-home, a third of a penny towards the exact
        // figure (between the two), and a whole penny either side.
        const betweenStep = direction === 'down' ? 1 : -1
        for (const amountPence of [3 * pence, 3 * pence + betweenStep, 3 * pence + 3, 3 * pence - 3]) {
          const { agree } = agreeFor(gross, profile, plan(amountPence / 100, 3), vehicle)
          expect(agree, `£${amountPence / 100} over 3 months on £${gross}`).toBe(true)
        }
        expect(agreeFor(gross, profile, plan((3 * pence) / 100, 3), vehicle).result.isAffordable).toBe(true)
        expect(agreeFor(gross, profile, plan((3 * pence + 3) / 100, 3), vehicle).result.isAffordable).toBe(false)
      })
    })

    it('agree on the share-of-spare-cash path either side of the 60-month cap', () => {
      for (const direction of ['down', 'up'] as const) {
        const gross = grossRounding(direction, from, profile)
        const { stored } = takeHomes(gross, profile)
        const pence = Math.round(stored * 100)
        // At 100% the whole stored take-home is saved: 60 of it is exactly
        // the cap, and each penny of price above it is a sixtieth of a penny
        // of take-home the flip must not wave through.
        for (const extraPence of [-1, 0, 1, 29, 30, 31, 60]) {
          const plan = { goalId: 'luxury', mode: 'save', saveFlavor: 'duration', rateMode: 'percent', rate: 100 } as const
          const { agree, result } = agreeFor(gross, profile, { ...plan, itemPrice: String((60 * pence + extraPence) / 100) }, false)
          expect(agree, `£${gross}, ${extraPence}p over 60 months of take-home`).toBe(true)
          expect(result.isAffordable).toBe(extraPence <= 0)
        }
      }
    })
  })

  it('agree at a small share, where a penny of take-home is under half a penny of saving', () => {
    // 1% of £3,345.62 is £33.4562, and 60 of those reach £2,007.37 to the
    // penny, so £3,345.62 is not the least take-home that does: £3,345.61
    // reaches £2,007.366, which is £2,007.37 to the penny as well.
    const plan = { goalId: 'luxury', mode: 'save', saveFlavor: 'duration', rateMode: 'percent', rate: 1, itemPrice: '2007.37' } as const
    const result = deriveResult(makeState({ ...plan, takeHome: '3345.61' }))!
    expect(result.requiredTakeHomeMonthly).toBe(3345.61)
    expect(result.isAffordable).toBe(true)
    const short = deriveResult(makeState({ ...plan, takeHome: '3345.60' }))!
    expect(short.isAffordable).toBe(false)
    expect(salaryFlip(short.requiredTakeHomeMonthly!, { kind: 'takehome', takeHomeMonthly: 3345.6 }).alreadyEnough).toBe(false)
  })

  it('leave take-home mode reading the take-home as typed', () => {
    const flip = salaryFlip(3345.6033, { kind: 'takehome', takeHomeMonthly: 3345.6 })
    expect(flip.alreadyEnough).toBe(true)
    expect(flip.takeHomeMonthlyGap).toBeCloseTo(0.0033, 6)
  })
})
