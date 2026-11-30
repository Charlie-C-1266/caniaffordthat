import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { deriveResult } from './derive'
import { DEFAULT_STATE } from '../state/defaults'
import type { CalculatorState } from '../state/types'

function makeState(overrides: Partial<CalculatorState>): CalculatorState {
  return { ...DEFAULT_STATE, ...overrides }
}

describe('deriveResult', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 6, 15)) // 15 July 2026
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns null until both item price and take-home are filled in', () => {
    expect(deriveResult(makeState({ itemPrice: '', takeHome: '2000' }))).toBeNull()
    expect(deriveResult(makeState({ itemPrice: '500', takeHome: '' }))).toBeNull()
    expect(deriveResult(makeState({ itemPrice: '0', takeHome: '2000' }))).toBeNull()
  })

  describe('saving up — duration flavour', () => {
    it('is affordable within the 60-month cap', () => {
      // £2000 take-home, no outgoings -> £2000 spare cash; 25% rate -> £500/mo.
      // Target £2000, so 4 months to save it.
      const result = deriveResult(makeState({ mode: 'save', saveFlavor: 'duration', itemPrice: '2000', takeHome: '2000', rate: 25 }))
      expect(result).not.toBeNull()
      expect(result?.isFeasible).toBe(true)
      expect(result?.isAffordable).toBe(true)
      expect(result?.months).toBe(4)
      expect(result?.verdictText).toBe("Yes — it's within reach.")
    })

    it('is not affordable when the contribution is 0 (rate rounds down to nothing)', () => {
      const result = deriveResult(
        makeState({
          mode: 'save',
          saveFlavor: 'duration',
          itemPrice: '1000',
          takeHome: '0.5',
          housing: '0.5',
          rate: 25,
        }),
      )
      // spareCash = max(0, 0.5 - 0.5) = 0 -> contribution = 0 -> Infinity months
      expect(result?.isFeasible).toBe(false)
      expect(result?.isAffordable).toBe(false)
      expect(result?.verdictText).toBe("No — that's a stretch.")
      // Outgoings take exactly all of the pay, so the budget is the reason —
      // "increase how much you save" would be a percentage of £0 (#356).
      expect(result?.verdictSub).toBe("Your outgoings use all of your take-home pay, so there's nothing left to save from.")
      expect(result?.verdictSub).not.toMatch(/increase how much you save/i)
    })

    it('is not affordable when feasible but the timeline exceeds 60 months', () => {
      // £200 spare cash, 50% rate -> £100/mo; £10,000 target -> exactly 100
      // months: feasible (well under the 600-month cap) but over the 60-month
      // affordability threshold.
      const result = deriveResult(makeState({ mode: 'save', saveFlavor: 'duration', itemPrice: '10000', takeHome: '200', rate: 50 }))
      expect(result?.isFeasible).toBe(true)
      expect(result?.months).toBe(100)
      expect(result?.isAffordable).toBe(false)
      expect(result?.verdictSub).toMatch(/over 5 years/i)
    })

    it('uses a fixed monthly amount instead of the % rate when rateMode is "amount"', () => {
      // £2,000 target; a typed £250/mo (ignoring the % rate entirely) -> 8 months.
      const result = deriveResult(
        makeState({
          mode: 'save',
          saveFlavor: 'duration',
          rateMode: 'amount',
          monthlyAmount: '250',
          rate: 25, // should be ignored
          itemPrice: '2000',
          takeHome: '2000',
        }),
      )
      expect(result?.contribution).toBe(250)
      expect(result?.months).toBe(8)
      expect(result?.isAffordable).toBe(true)
    })

    it('is not feasible when the fixed monthly amount is blank or zero', () => {
      const result = deriveResult(
        makeState({
          mode: 'save',
          saveFlavor: 'duration',
          rateMode: 'amount',
          monthlyAmount: '',
          itemPrice: '2000',
          takeHome: '2000',
        }),
      )
      expect(result?.contribution).toBe(0)
      expect(result?.isFeasible).toBe(false)
      expect(result?.verdictSub).toMatch(/increase how much you save/i)
    })
  })

  describe('saving up — goal-date flavour', () => {
    it('is affordable when the required contribution fits spare cash', () => {
      const result = deriveResult(makeState({ mode: 'save', saveFlavor: 'goal', itemPrice: '1200', takeHome: '2000', goalMonths: 12 }))
      expect(result?.isFeasible).toBe(true)
      expect(result?.contribution).toBeCloseTo(100, 6)
      expect(result?.isAffordable).toBe(true)
      expect(result?.fits).toBe(true)
    })

    it('is not affordable when the required contribution exceeds spare cash', () => {
      const result = deriveResult(makeState({ mode: 'save', saveFlavor: 'goal', itemPrice: '12000', takeHome: '500', goalMonths: 12 }))
      expect(result?.fits).toBe(false)
      expect(result?.isAffordable).toBe(false)
      expect(result?.verdictSub).toMatch(/more than your spare cash/)
    })

    it('tiers the "fits" copy by how much of take-home pay the contribution uses', () => {
      // No outgoings in any of these, so spare cash equals take-home and the
      // share-of-income bands decide (they are the stricter of the two).

      // £100 contribution / £2000 take-home = 5% -> comfortable
      const comfortable = deriveResult(makeState({ mode: 'save', saveFlavor: 'goal', itemPrice: '1200', takeHome: '2000', goalMonths: 12 }))
      expect(comfortable?.verdictSub).toMatch(/comfortably/)

      // £250 / £1000 = 25% -> a "good chunk", not comfortable, not tight
      const moderate = deriveResult(makeState({ mode: 'save', saveFlavor: 'goal', itemPrice: '3000', takeHome: '1000', goalMonths: 12 }))
      expect(moderate?.isAffordable).toBe(true)
      expect(moderate?.verdictSub).toMatch(/good chunk/)
      expect(moderate?.verdictSub).not.toMatch(/comfortably|tight/)

      // £500 / £1000 = 50% -> tight, even though it is only half the spare cash
      const tight = deriveResult(makeState({ mode: 'save', saveFlavor: 'goal', itemPrice: '6000', takeHome: '1000', goalMonths: 12 }))
      expect(tight?.isAffordable).toBe(true)
      expect(tight?.verdictSub).toMatch(/tight/)
    })

    it('counts regular saving against spare cash, which can turn a fitting plan into a stretch', () => {
      // £600/month needed, £800 spare before the user's own saving is
      // counted — comfortably affordable until £300/month of it is already
      // going into an ISA, which leaves only £500.
      const base = makeState({ mode: 'save', saveFlavor: 'goal', itemPrice: '7200', takeHome: '2000', housing: '1200', goalMonths: 12 })
      const before = deriveResult(base)
      expect(before?.spareCash).toBe(800)
      expect(before?.isAffordable).toBe(true)

      const after = deriveResult({ ...base, savingsMonthly: '300' })
      expect(after?.spareCash).toBe(500)
      expect(after?.regularSaving).toBe(300)
      expect(after?.isAffordable).toBe(false)
      // Saving is the one committed line the user could stop, so say so.
      expect(after?.verdictSub).toContain('paused the £300/month')
    })

    it('adds regular saving to the take-home the plan would need', () => {
      const state = makeState({ mode: 'save', saveFlavor: 'goal', itemPrice: '7200', takeHome: '2000', housing: '1200', goalMonths: 12 })
      // Essentials (£1,200) + the £600 commitment, with nothing being saved.
      expect(deriveResult(state)?.requiredTakeHomeMonthly).toBeCloseTo(1800, 6)
      // The same plan for someone already saving £300 needs that much more.
      expect(deriveResult({ ...state, savingsMonthly: '300' })?.requiredTakeHomeMonthly).toBeCloseTo(2100, 6)
    })
  })

  describe('an over-committed budget names itself as the cause (#356)', () => {
    // With committed outgoings at or above take-home, spareCashOf floors spare
    // cash at £0, so a share of it is £0 and monthsToSave returns Infinity.
    // Both infeasible branches then gave advice nobody could act on: the
    // saving slider is a percentage of £0, and the fund asked someone with
    // nothing spare to set £1,200 aside.

    /** The repro state: £2,500 sofa, £900 take-home, £1,200 housing. */
    const overBudget = (overrides: Partial<CalculatorState> = {}) =>
      makeState({
        goalId: 'big',
        mode: 'save',
        saveFlavor: 'duration',
        itemName: 'Sofa',
        itemPrice: '2500',
        takeHome: '900',
        housing: '1200',
        rate: 25,
        ...overrides,
      })

    it.each([
      ['% of spare cash', { rateMode: 'percent' } as const],
      ['a £0 fixed amount', { rateMode: 'amount', monthlyAmount: '0' } as const],
    ])('names the £300 shortfall in the standard flow, with %s', (_label, overrides) => {
      const result = deriveResult(overBudget(overrides))!
      expect(result.spareCash).toBe(0)
      expect(result.isFeasible).toBe(false)
      expect(result.verdictSub).toBe(
        "Your outgoings are £300/month more than your take-home pay, so there's nothing left to save from. Trimming them, or a higher take-home, is the first step.",
      )
      expect(result.verdictSub).not.toMatch(/Increase how much you save/i)
      // Unchanged, as the issue requires.
      expect(result.isAffordable).toBe(false)
      expect(result.verdictText).toBe("No — that's a stretch.")
      expect(result.projection).toBeNull()
    })

    it.each([
      ['% of spare cash', { rateMode: 'percent' } as const],
      ['a blank fixed amount', { rateMode: 'amount', monthlyAmount: '' } as const],
    ])('says outgoings use all of the pay when they exactly match it, with %s', (_label, overrides) => {
      // The tie gets its own sentence rather than "£0/month more", which is
      // the same contradiction #335 fixed elsewhere.
      const result = deriveResult(overBudget({ takeHome: '1200', ...overrides }))!
      expect(result.spareCash).toBe(0)
      expect(result.verdictSub).toBe("Your outgoings use all of your take-home pay, so there's nothing left to save from.")
      expect(result.verdictSub).not.toContain('£0')
    })

    it.each([
      ['over budget', '1100', "Your outgoings are £100/month more than your take-home pay, so there's nothing left to save from."],
      ['exactly on budget', '1200', 'Your outgoings use all of your take-home pay'],
    ])('keeps the cushion as a target rather than something to set aside now (%s)', (_label, takeHome, expected) => {
      const result = deriveResult(
        makeState({ goalId: 'emergency', mode: 'save', saveFlavor: 'duration', takeHome, housing: '1200', coverMonths: 3 }),
      )!
      expect(result.spareCash).toBe(0)
      expect(result.isFeasible).toBe(false)
      expect(result.verdictSub).toContain(expected)
      expect(result.verdictSub).toContain('A 1-month cushion of £1,200 is the first target once there is.')
      // The advice that asked for money the user does not have.
      expect(result.verdictSub).not.toContain('Set aside whatever you can')
      expect(result.verdictSub).not.toContain('solid first milestone')
      expect(result.verdictText).toBe('This one will take time.')
    })

    it('counts regular saving towards the outgoings that caused it', () => {
      // £1,000 take-home, £800 essentials and £300/month of saving is a £100
      // shortfall — committedOutgoingsOf is the figure spare cash is measured
      // against, so it has to be the one quoted.
      const result = deriveResult(overBudget({ takeHome: '1000', housing: '800', savingsMonthly: '300' }))!
      expect(result.spareCash).toBe(0)
      expect(result.verdictSub).toContain('£100/month more than your take-home pay')
    })

    it.each([
      ['a pence-level shortfall', { takeHome: '1199.60', housing: '1200' }],
      ['a large shortfall', { takeHome: '900', housing: '1200' }],
      ['an exact tie', { takeHome: '1200', housing: '1200' }],
    ])('leaves no NaN, Infinity or stray minus sign in the copy (%s)', (_label, overrides) => {
      const result = deriveResult(overBudget(overrides))!
      const copy = [result.headline, result.subheadline, result.verdictText, result.verdictSub].join(' ')
      expect(copy).not.toMatch(/NaN|Infinity/)
      expect(copy).not.toMatch(/-£|£-/)
    })

    it('still gives the generic advice when there is spare cash but the plan is too slow', () => {
      // The case the generic wording is right for: £5 spare cash at 25% is
      // £1.25/month towards £1,000,000, which never arrives inside 600 months.
      const result = deriveResult(overBudget({ itemPrice: '1000000', takeHome: '1205', housing: '1200' }))!
      expect(result.spareCash).toBe(5)
      expect(result.isFeasible).toBe(false)
      expect(result.verdictSub).toBe('Increase how much you save each month, or lower the price.')
    })

    it('still gives the generic advice for a £0 fixed amount when there is spare cash', () => {
      const result = deriveResult(overBudget({ takeHome: '2000', housing: '0', rateMode: 'amount', monthlyAmount: '0' }))!
      expect(result.spareCash).toBe(2000)
      expect(result.isFeasible).toBe(false)
      expect(result.verdictSub).toBe('Increase how much you save each month, or lower the price.')
    })

    it("still gives the fund's generic milestone advice when there is spare cash", () => {
      // £1 spare cash at 25% is 25p/month towards a 12-month cushion of
      // £23,988 — infeasible, but not because the budget leaves nothing.
      const result = deriveResult(
        makeState({ goalId: 'emergency', mode: 'save', saveFlavor: 'duration', takeHome: '2000', housing: '1999', coverMonths: 12 }),
      )!
      expect(result.spareCash).toBe(1)
      expect(result.isFeasible).toBe(false)
      expect(result.verdictSub).toContain('Set aside whatever you can each month')
      expect(result.verdictSub).not.toContain('nothing left to save from')
    })

    it.each([
      ['goal-date saving', { mode: 'save', saveFlavor: 'goal', goalMonths: 12 } as const],
      ['finance', { mode: 'monthly', term: 12, growth: 0 } as const],
    ])('leaves the %s flow on its own shortfall wording', (_label, overrides) => {
      // Those flows always have a contribution, so they are never infeasible
      // and must keep the "is £X more than your spare cash" sentence.
      const result = deriveResult(overBudget(overrides))!
      expect(result.isFeasible).toBe(true)
      expect(result.verdictSub).toContain('more than your spare cash')
      expect(result.verdictSub).not.toContain('nothing left to save from')
    })
  })

  describe('paying monthly (finance)', () => {
    it('computes total cost and interest paid, and is affordable when it fits', () => {
      const result = deriveResult(makeState({ mode: 'monthly', itemPrice: '1200', takeHome: '2000', term: 12, growth: 0 }))
      expect(result?.contribution).toBeCloseTo(100, 6)
      expect(result?.totalCost).toBeCloseTo(1200, 6)
      expect(result?.interestPaid).toBeCloseTo(0, 6)
      expect(result?.isAffordable).toBe(true)
      expect(result?.contributionRowLabel).toBe('MONTHLY PAYMENT')
      expect(result?.targetRowLabel).toBe('AMOUNT TO FINANCE')
    })

    it('is not affordable when the payment exceeds spare cash', () => {
      const result = deriveResult(makeState({ mode: 'monthly', itemPrice: '12000', takeHome: '500', term: 12 }))
      expect(result?.fits).toBe(false)
      expect(result?.isAffordable).toBe(false)
    })
  })

  describe('emergency fund', () => {
    it('derives the target from cover months x essential spend, ignoring itemPrice', () => {
      // Essentials = 500 + 100 + 200 + 100 + 100 = 1000; 6 months cover -> 6000 target.
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'duration',
          itemPrice: '',
          takeHome: '3000',
          housing: '500',
          utilities: '100',
          groceries: '200',
          transport: '100',
          debts: '100',
          coverMonths: 6,
          rate: 100,
        }),
      )
      expect(result).not.toBeNull()
      expect(result?.grossTarget).toBe(6000)
      // spareCash = 3000 - 1000 = 2000; 100% rate -> 2000/mo; 6000/2000 = 3 months.
      expect(result?.spareCash).toBe(2000)
      expect(result?.months).toBe(3)
      expect(result?.isAffordable).toBe(true)
    })

    it('subtracts money already set aside from the target', () => {
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'duration',
          takeHome: '3000',
          housing: '1000',
          coverMonths: 6,
          savings: '2000',
        }),
      )
      // grossTarget = 6 x 1000 = 6000; target = 6000 - 2000 = 4000.
      expect(result?.grossTarget).toBe(6000)
      expect(result?.target).toBe(4000)
    })

    it('reports "You\'re already covered" when existing savings meet the target', () => {
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'duration',
          takeHome: '3000',
          housing: '1000',
          coverMonths: 6,
          savings: '7500',
        }),
      )
      // grossTarget = 6 x 1000 = 6000; savings already exceed it -> nothing left to save.
      expect(result?.target).toBe(0)
      expect(result?.headline).toBe("You're already covered")
      expect(result?.subheadline).toMatch(/£6,000/)
      expect(result?.subheadline).toMatch(/easy-access/)
    })

    it('returns null when essentials are all zero, since there is no target to derive', () => {
      const result = deriveResult(makeState({ goalId: 'emergency', mode: 'save', itemPrice: '', takeHome: '3000', coverMonths: 6 }))
      expect(result).toBeNull()
    })

    it('frames the result as building a cushion kept in easy-access savings', () => {
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'duration',
          takeHome: '3000',
          housing: '1000',
          coverMonths: 3,
          rate: 100,
        }),
      )
      expect(result?.resultEyebrow).toBe('Time to build your fund')
      expect(result?.verdictText).toBe('Yes — you can build this.')
      expect(result?.subheadline).toMatch(/cushion/)
      expect(result?.subheadline).toMatch(/easy-access/)
    })

    it('suggests a 1-month milestone when the full fund is a long way off', () => {
      // essentials 1000 -> 3-month target 3000; spareCash 10 -> ~300 months (over the 60-month cap).
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'duration',
          takeHome: '1010',
          housing: '1000',
          coverMonths: 3,
          rate: 100,
        }),
      )
      expect(result?.isAffordable).toBe(false)
      expect(result?.verdictText).toBe('This one will take time.')
      expect(result?.verdictSub).toMatch(/1-month cushion/)
      expect(result?.verdictSub).toMatch(/£1,000/)
    })

    it('honours a goal date: sizes the monthly saving to hit the cushion by then', () => {
      // grossTarget = 3 x 1000 = 3000; goal date 6 months out, 0% interest ->
      // £500/mo needed. spareCash = 3000 - 1000 = 2000, so it fits.
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'goal',
          takeHome: '3000',
          housing: '1000',
          coverMonths: 3,
          goalMonths: 6,
          growth: 0,
        }),
      )
      expect(result?.months).toBe(6)
      expect(result?.contribution).toBe(500)
      expect(result?.resultEyebrow).toBe('Monthly saving needed')
      expect(result?.headline).toBe('£500/mo')
      expect(result?.isAffordable).toBe(true)
      expect(result?.verdictText).toBe('Yes — you can build this.')
      expect(result?.subheadline).toMatch(/easy-access/)
    })

    it('flags a goal date that needs more per month than the spare cash allows', () => {
      // grossTarget 3000 over 2 months -> £1,500/mo needed, but spare cash is
      // only 3000 - 1000 = 2000... still fits. Push essentials up so it doesn't:
      // spareCash = 1600 - 1000 = 600; 3000 over 2 months -> £1,500/mo.
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'goal',
          takeHome: '1600',
          housing: '1000',
          coverMonths: 3,
          goalMonths: 2,
          growth: 0,
        }),
      )
      expect(result?.contribution).toBe(1500)
      expect(result?.fits).toBe(false)
      expect(result?.isAffordable).toBe(false)
      expect(result?.verdictText).toBe('Not by that date.')
      expect(result?.verdictSub).toMatch(/more than your spare cash/)
    })

    it('offers to pause other saving when that alone would hit the date', () => {
      // spareCash = 2500 - 1000 housing - 400 regular saving = 1100, against a
      // 3 x 1000 = 3000 cushion over 2 months -> £1,500/mo. The £400 gap is
      // exactly what goes into other pots each month, so pausing those closes
      // it — and on this goal that saving is, by the Budget step's own field
      // hint, money that isn't already going into this cushion.
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'goal',
          takeHome: '2500',
          housing: '1000',
          savingsMonthly: '400',
          coverMonths: 3,
          goalMonths: 2,
          growth: 0,
        }),
      )
      expect(result?.contribution).toBe(1500)
      expect(result?.fits).toBe(false)
      expect(result?.verdictSub).toContain('£400 more than your spare cash')
      expect(result?.verdictSub).toContain('a later date needs less each month')
      expect(result?.verdictSub).toContain('paused the £400/month you put into other savings')
    })

    it('describes a goal date that fits as a share of take-home pay, in the cushion voice', () => {
      // grossTarget = 3 x 500 = 1500 over 3 months -> £500/mo: 10% of the
      // £5,000 take-home and 11% of the £4,500 spare cash, comfortable on both
      // readings.
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'goal',
          takeHome: '5000',
          housing: '500',
          coverMonths: 3,
          goalMonths: 3,
          growth: 0,
        }),
      )
      expect(result?.contribution).toBe(500)
      expect(result?.verdictSub).toBe(
        '£500/month reaches your cushion by October 2026 — 10% of your take-home pay, comfortably within your £4,500 spare cash.',
      )
    })

    it('calls a goal date a good chunk when it lands in the middle income band', () => {
      // 3 x 1000 = 3000 over 3 months -> £1,000/mo: 25% of a £4,000 take-home
      // (the middle band) but only 33% of the £3,000 spare cash, so the income
      // reading is the one that decides it.
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'goal',
          takeHome: '4000',
          housing: '1000',
          coverMonths: 3,
          goalMonths: 3,
          growth: 0,
        }),
      )
      expect(result?.contribution).toBe(1000)
      expect(result?.verdictSub).toContain('25% of your take-home pay')
      expect(result?.verdictSub).toContain('a good chunk of your £3,000 spare cash, but it fits')
    })

    it('calls a goal date tight when it takes a large share of take-home pay', () => {
      // 3 x 1000 = 3000 over 2 months -> £1,500/mo: 50% of a £3,000 take-home,
      // past the 30% ceiling, though it still fits the £2,000 spare cash.
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'goal',
          takeHome: '3000',
          housing: '1000',
          coverMonths: 3,
          goalMonths: 2,
          growth: 0,
        }),
      )
      expect(result?.contribution).toBe(1500)
      expect(result?.fits).toBe(true)
      expect(result?.verdictSub).toContain('reaches your cushion')
      expect(result?.verdictSub).toContain('50% of your take-home pay')
      expect(result?.verdictSub).toContain("it fits within your £2,000 spare cash, but it's tight")
    })

    it('lets the spare-cash headroom floor tighten the cushion verdict too', () => {
      // £500/mo is 5% of a £10,000 take-home — comfortable on income alone —
      // but 71% of the £700 spare cash a £9,300 housing cost leaves, so the
      // floor decides the band exactly as it does in the other flows.
      // grossTarget = 1 x 9300, less £8,300 already set aside -> £1,000 over 2
      // months.
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'goal',
          takeHome: '10000',
          housing: '9300',
          savings: '8300',
          coverMonths: 1,
          goalMonths: 2,
          growth: 0,
        }),
      )
      expect(result?.contribution).toBe(500)
      expect(result?.verdictSub).toContain('5% of your take-home pay')
      expect(result?.verdictSub).toContain("but it's tight")
    })
  })

  describe('projection', () => {
    it('caps at 24 charted months and flags overflow for longer timelines', () => {
      const result = deriveResult(makeState({ mode: 'monthly', itemPrice: '12000', takeHome: '5000', term: 36 }))
      expect(result?.projection?.points).toHaveLength(25) // month 0 + the 24-month cap
      expect(result?.projection?.hasOverflow).toBe(true)
      expect(result?.projection?.endLabel).toMatch(/\+$/)
    })

    it('does not flag overflow for timelines at or under 24 months', () => {
      const result = deriveResult(makeState({ mode: 'monthly', itemPrice: '1200', takeHome: '2000', term: 12 }))
      expect(result?.projection?.points).toHaveLength(13) // month 0 + 12 months
      expect(result?.projection?.hasOverflow).toBe(false)
    })

    it('grows the balance to the full target by the final month', () => {
      const result = deriveResult(makeState({ mode: 'monthly', itemPrice: '1200', takeHome: '2000', term: 6 }))
      const points = result?.projection?.points ?? []
      expect(points.at(-1)?.value).toBe(result?.projection?.target)
      expect(points[1].value).toBeLessThan(result?.projection?.target ?? 0)
    })

    it('is null when there is nothing to project (an already-met target)', () => {
      // £1,000 item, £1,000 already saved -> target 0 -> no projection to draw.
      const result = deriveResult(makeState({ mode: 'save', saveFlavor: 'goal', itemPrice: '1000', savings: '1000', takeHome: '2000' }))
      expect(result?.target).toBe(0)
      expect(result?.projection).toBeNull()
    })
  })

  describe('requiredTakeHomeMonthly (reverse "what salary?" mode)', () => {
    it('for a fixed commitment (finance) is essentials plus the monthly payment', () => {
      // £1,200 over 12 months at 0% -> £100/mo payment; £500 essentials.
      const result = deriveResult(makeState({ mode: 'monthly', itemPrice: '1200', takeHome: '2000', housing: '500', term: 12, growth: 0 }))
      expect(result?.contribution).toBeCloseTo(100, 6)
      expect(result?.requiredTakeHomeMonthly).toBeCloseTo(600, 6) // 500 essentials + 100 payment
    })

    it('for share-of-spare-cash saving reverses the 60-month affordability cap', () => {
      // £6,000 target, 50% save rate, 0% growth. To reach it in 60 months you'd
      // need £100/mo -> £200 spare cash at 50% -> £200 take-home (no essentials).
      const result = deriveResult(
        makeState({ mode: 'save', saveFlavor: 'duration', itemPrice: '6000', takeHome: '2000', rate: 50, growth: 0 }),
      )
      expect(result?.requiredTakeHomeMonthly).toBeCloseTo(200, 6)
    })

    it('is null for a fixed-amount save, which does not depend on income', () => {
      const result = deriveResult(
        makeState({
          mode: 'save',
          saveFlavor: 'duration',
          rateMode: 'amount',
          monthlyAmount: '250',
          itemPrice: '2000',
          takeHome: '2000',
        }),
      )
      expect(result?.requiredTakeHomeMonthly).toBeNull()
    })
  })
})

// The branches that only appear when a plan can't work, or when a figure lands
// exactly on a boundary. All of these were previously unexercised.
describe('deriveResult — the breakdown rows', () => {
  // The standard card's GOAL row and already-saved label. The emergency fund
  // has no item name and is "set aside" rather than saved towards, so it words
  // both its own way.
  const takeHome = '2000'

  it('names the fund, its gross target and its months of cover for an emergency fund', () => {
    const result = deriveResult(makeState({ goalId: 'emergency', mode: 'save', coverMonths: 6, housing: '750', takeHome }))
    expect(result?.goalRowValue).toBe('Emergency fund — £4,500 (6 mo)')
    expect(result?.savedRowLabel).toBe('ALREADY SET ASIDE')
  })

  it("names the user's own item for an ordinary goal", () => {
    const result = deriveResult(makeState({ goalId: 'holiday', itemName: 'Japan trip', itemPrice: '10000', takeHome }))
    expect(result?.goalRowValue).toBe('Japan trip — £10,000')
    expect(result?.savedRowLabel).toBe('ALREADY SAVED')
  })

  it('falls back to the goal name when no item name was typed, and to "Your goal" with no goal at all', () => {
    expect(deriveResult(makeState({ goalId: 'holiday', itemName: '', itemPrice: '10000', takeHome }))?.goalRowValue).toBe(
      'Holiday — £10,000',
    )
    expect(deriveResult(makeState({ goalId: null, itemName: '', itemPrice: '10000', takeHome }))?.goalRowValue).toBe('Your goal — £10,000')
  })
})

/** A duration plan saving nothing each month, so the target is never reached. */
const savingNothing = (overrides: Partial<CalculatorState> = {}) =>
  makeState({
    goalId: 'holiday',
    mode: 'save',
    saveFlavor: 'duration',
    itemPrice: '4000',
    takeHome: '2000',
    rateMode: 'amount',
    monthlyAmount: '0',
    ...overrides,
  })

describe('deriveResult — infeasible and boundary plans', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 6, 15))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('marks a duration plan saving £0/month infeasible, with no headline and no Infinity', () => {
    const result = deriveResult(savingNothing())

    expect(result).not.toBeNull()
    expect(result?.isFeasible).toBe(false)
    expect(result?.isAffordable).toBe(false)
    // `!isFeasible` picks the empty headline rather than "Infinity months".
    expect(result?.headline).toBe('')
    expect(result?.subheadline).toBe('')
    expect(result?.verdictSub).toContain('Increase how much you save')
    for (const text of [result?.headline, result?.subheadline, result?.verdictSub, result?.verdictText]) {
      expect(text).not.toMatch(/NaN|Infinity/)
    }
  })

  it('leaves the projection off an infeasible plan', () => {
    expect(deriveResult(savingNothing())?.projection).toBeNull()
  })

  it('marks an emergency fund with no spare cash infeasible and names the budget as the cause', () => {
    // Take-home exactly equals outgoings, so spare cash is £0 and the
    // share-of-spare-cash contribution is £0 — the fund is never reached.
    const result = deriveResult(
      makeState({
        goalId: 'emergency',
        mode: 'save',
        saveFlavor: 'duration',
        takeHome: '1000',
        housing: '1000',
        coverMonths: 3,
      }),
    )

    expect(result).not.toBeNull()
    expect(result?.isFeasible).toBe(false)
    expect(result?.isAffordable).toBe(false)
    // emergencyCopy's `if (c.isFeasible)` is skipped, so both stay empty.
    expect(result?.headline).toBe('')
    expect(result?.subheadline).toBe('')
    // Outgoings take exactly all of the pay, so the fund names that rather
    // than telling someone with nothing spare to set £1,000 aside (#356). The
    // cushion is kept as the first target to work towards.
    expect(result?.verdictSub).toBe(
      "Your outgoings use all of your take-home pay, so there's nothing left to save from. A 1-month cushion of £1,000 is the first target once there is.",
    )
    expect(result?.verdictSub).not.toContain('Set aside whatever you can')
    expect(result?.verdictText).toBe('This one will take time.')
    expect(result?.verdictSub).not.toMatch(/NaN|Infinity/)
  })

  it('says "1 month" in the singular when the plan takes exactly one month', () => {
    // Saving the whole target in one go: months === 1, the singular side of
    // monthsLabel, which every other test's multi-month plan skips.
    const result = deriveResult(
      makeState({
        goalId: 'holiday',
        mode: 'save',
        saveFlavor: 'duration',
        itemPrice: '1000',
        takeHome: '2000',
        rateMode: 'amount',
        monthlyAmount: '1000',
      }),
    )

    expect(result?.isFeasible).toBe(true)
    expect(result?.headline).toContain('1 month')
    expect(result?.headline).not.toContain('1 months')
  })

  it('says "1 month" in the singular for the emergency fund too', () => {
    const result = deriveResult(
      makeState({
        goalId: 'emergency',
        mode: 'save',
        saveFlavor: 'duration',
        takeHome: '2000',
        housing: '500',
        coverMonths: 1,
        rateMode: 'amount',
        monthlyAmount: '500',
      }),
    )

    expect(result?.isFeasible).toBe(true)
    expect(result?.headline).toContain('1 month')
    expect(result?.headline).not.toContain('1 months')
  })

  it('says you can afford it now when savings already cover the price', () => {
    // target = max(0, price - savings) = 0, so monthsToSave returns 0 and the
    // duration headline takes its "already there" branch instead of naming a
    // date. Nothing is left to save, so no projection either.
    const result = deriveResult(
      makeState({
        goalId: 'holiday',
        mode: 'save',
        saveFlavor: 'duration',
        itemPrice: '1000',
        savings: '1500',
        takeHome: '2000',
        rateMode: 'amount',
        monthlyAmount: '200',
      }),
    )

    expect(result?.isFeasible).toBe(true)
    expect(result?.isAffordable).toBe(true)
    expect(result?.headline).toBe('You can afford it now')
    expect(result?.projection).toBeNull()
  })

  describe('when savings already cover the price (#343)', () => {
    const covered = { goalId: 'holiday', itemPrice: '1000', takeHome: '2000' } as const
    // Every non-emergency plan kind, so the shared "already covered" copy is
    // checked wherever a saving or finance quote used to leak through.
    const plans: [string, Partial<CalculatorState>][] = [
      ['duration, fixed amount', { mode: 'save', saveFlavor: 'duration', rateMode: 'amount', monthlyAmount: '200' }],
      ['duration, share of spare cash', { mode: 'save', saveFlavor: 'duration', rateMode: 'percent', rate: 25 }],
      ['goal date', { mode: 'save', saveFlavor: 'goal', goalMonths: 8 }],
      ['finance at 0% APR', { mode: 'monthly', term: 12, growth: 0 }],
      ['finance at 9.9% APR', { mode: 'monthly', term: 12, growth: 9.9 }],
    ]
    const savingsLevels: [string, string][] = [
      ['equal to the price', '1000'],
      ['above the price', '1500'],
    ]

    describe.each(savingsLevels)('with savings %s', (_label, savings) => {
      it.each(plans)('%s: says it is affordable now, with no saving or finance plan', (_plan, overrides) => {
        const result = deriveResult(makeState({ ...covered, ...overrides, savings }))!
        const copy = [result.headline, result.subheadline, result.verdictText, result.verdictSub].join(' ')

        expect(result.target).toBe(0)
        expect(result.isAffordable).toBe(true)
        expect(result.verdictText).toBe("Yes — it's within reach.")
        expect(result.headline).toBe('You can afford it now')
        expect(result.subheadline).toBe(
          `You've already saved £${Number(savings).toLocaleString('en-GB')} — enough to cover the £1,000 price.`,
        )
        expect(result.verdictSub).toBe("There's nothing left to save or borrow, so it needs nothing from your monthly budget.")
        expect(copy).not.toMatch(/Saving £[\d,]+\/month/)
        expect(copy).not.toMatch(/save this much each month/)
        expect(copy).not.toMatch(/Financing £0/)
        expect(copy).not.toMatch(/£0\/mo/)
        expect(result.contribution).toBe(0)
        expect(result.projection).toBeNull()
        // The budget donut has no slice for the item when nothing is needed.
        expect(result.budget.newCost).toBe(0)
        expect(result.budget.leftover).toBe(result.spareCash)
      })
    })

    it('keeps the normal duration copy when savings are £1 short of the price', () => {
      const result = deriveResult(
        makeState({ ...covered, mode: 'save', saveFlavor: 'duration', rateMode: 'amount', monthlyAmount: '200', savings: '999' }),
      )!
      expect(result.target).toBe(1)
      expect(result.contribution).toBe(200)
      expect(result.headline).toBe('1 month — August 2026')
      expect(result.subheadline).toBe("Saving £200/month, you'll reach £1,000 by then.")
    })

    it('keeps the normal goal-date and finance copy when savings are £1 short of the price', () => {
      const goal = deriveResult(makeState({ ...covered, mode: 'save', saveFlavor: 'goal', goalMonths: 8, savings: '999', growth: 0 }))!
      expect(goal.headline).toBe('£0/mo') // £1 over 8 months rounds to £0 — the existing whole-pound display
      expect(goal.subheadline).toMatch(/you'd need to save this much each month/)

      const finance = deriveResult(makeState({ ...covered, mode: 'monthly', term: 12, growth: 9.9, savings: '999' }))!
      expect(finance.subheadline).toBe('Financing £1 at 9.9% APR over 12 months.')
    })

    it.each([
      ['duration', 'duration'],
      ['goal date', 'goal'],
    ] as const)('leaves the emergency fund on its own cushion wording (%s)', (_label, saveFlavor) => {
      const result = deriveResult(
        makeState({ goalId: 'emergency', mode: 'save', saveFlavor, takeHome: '3000', housing: '1000', coverMonths: 6, savings: '7500' }),
      )!
      expect(result.headline).toBe("You're already covered")
      expect(result.subheadline).toBe("You've already set aside your 6-month cushion (£6,000). Keep it in an easy-access savings account.")
      expect(result.verdictText).toBe('Yes — you can build this.')
      expect(result.verdictSub).toBe("There's nothing left to put aside — your cushion is already in place.")
      expect(result.contribution).toBe(0)
    })
  })

  it('survives a very large price without producing NaN or Infinity copy', () => {
    const result = deriveResult(
      makeState({
        goalId: 'holiday',
        mode: 'save',
        saveFlavor: 'duration',
        itemPrice: '1e15',
        takeHome: '2000',
        rateMode: 'amount',
        monthlyAmount: '100',
      }),
    )

    expect(result).not.toBeNull()
    for (const text of [result?.headline, result?.subheadline, result?.verdictSub, result?.verdictText]) {
      expect(text).not.toMatch(/NaN|Infinity/)
    }
  })
})
