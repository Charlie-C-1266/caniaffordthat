import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { deriveResult } from './derive'
import { hydrateStateFromUrl } from './urlState'
import { DEFAULT_STATE } from '../state/defaults'
import type { CalculatorState } from '../state/types'

function makeState(overrides: Partial<CalculatorState>): CalculatorState {
  return { ...DEFAULT_STATE, ...overrides }
}

/** #349's repro state: a £500 holiday, £2,000 spare cash and £5,000/month typed as a fixed amount. */
const fixedAmount = (overrides: Partial<CalculatorState> = {}) =>
  makeState({
    goalId: 'holiday',
    mode: 'save',
    saveFlavor: 'duration',
    rateMode: 'amount',
    itemPrice: '500',
    takeHome: '2000',
    monthlyAmount: '5000',
    ...overrides,
  })

/** #342's repro state: an emergency fund on £2,500 take-home with £1,000 housing, a 3-month cushion and a 12-month term that only finance would read. */
const emergency = (overrides: Partial<CalculatorState>) =>
  makeState({ goalId: 'emergency', takeHome: '2500', housing: '1000', coverMonths: 3, term: 12, rate: 25, growth: 0, ...overrides })

/** #392's repro state: £6,000 at £1,500/month on £1,000 take-home, judged "No" because the amount is £500 more than spare cash. */
const fixedAmountNo = (overrides: Partial<CalculatorState> = {}) =>
  makeState({
    goalId: 'luxury',
    mode: 'save',
    saveFlavor: 'duration',
    itemPrice: '6000',
    takeHomeMode: 'takehome',
    takeHome: '1000',
    rateMode: 'amount',
    monthlyAmount: '1500',
    growth: 0,
    ...overrides,
  })

/** #406's repro state: an emergency fund whose essentials come to £1,160.90 a month, with three months of it saved to the penny. */
const pennyCushion = (overrides: Partial<CalculatorState> = {}) =>
  makeState({
    goalId: 'emergency',
    mode: 'save',
    saveFlavor: 'duration',
    takeHome: '2500',
    housing: '650.45',
    utilities: '210.30',
    groceries: '300.15',
    coverMonths: 3,
    savings: '3482.70',
    growth: 0,
    ...overrides,
  })

/** #356's repro state: a £2,500 sofa on £900 take-home against £1,200 housing. */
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
      expect(result?.verdictSub).toBe("That's over 5 years — try saving a bigger share each month.")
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

    it.each([
      [
        'a 1-month fund, where that cushion is the whole goal',
        { coverMonths: 1 },
        'Your 1-month cushion of £1,200 is the target once there is.',
      ],
      [
        'a month already set aside',
        { coverMonths: 3, savings: '1200' },
        'Topping up to a 2-month cushion of £2,400 is the next target once there is.',
      ],
      [
        'savings within a month of the goal',
        { coverMonths: 3, savings: '2400' },
        'Your 3-month cushion of £3,600 is the target once there is.',
      ],
    ])('names the next cushion the user lacks, not a 1-month first target, for %s (#357)', (_label, overrides, expected) => {
      const result = deriveResult(
        makeState({ goalId: 'emergency', mode: 'save', saveFlavor: 'duration', takeHome: '1100', housing: '1200', ...overrides }),
      )!
      expect(result.spareCash).toBe(0)
      expect(result.verdictSub).toContain("so there's nothing left to save from.")
      expect(result.verdictSub).toContain(expected)
      expect(result.verdictSub).not.toContain('A 1-month cushion')
    })

    it.each([
      ['40p', '1199.60'],
      ['49p', '1199.51'],
    ])('writes a %s shortfall as £1, never as £0 (#335)', (_label, takeHome) => {
      const result = deriveResult(overBudget({ takeHome }))!
      expect(result.verdictSub).toContain('Your outgoings are £1/month more than your take-home pay')
      expect(result.verdictSub).not.toContain('£0')
    })

    it.each([
      // Each sums to a hair over or under take-home in floating point.
      ['a hair over', '1200.36', '1000.07', '200.29'],
      ['a hair under', '1201.14', '1000.01', '201.13'],
    ])('reads pence outgoings that exactly match take-home as a tie, though they sum to %s', (_label, takeHome, housing, utilities) => {
      const result = deriveResult(overBudget({ takeHome, housing, utilities }))!
      expect(result.isFeasible).toBe(false)
      expect(result.verdictSub).toBe("Your outgoings use all of your take-home pay, so there's nothing left to save from.")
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
      // Nothing is set aside towards the 12 months, so one month is still a
      // genuine first step (#357).
      expect(result.verdictSub).toBe('Set aside whatever you can each month — even £1,999 (a 1-month cushion) is a solid first milestone.')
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

  describe('a fixed monthly saving is judged against spare cash (#349)', () => {
    // The duration branch never set `fits`, and durationCopy decided
    // affordability from the timeline alone. In percent mode the contribution
    // is a share of spare cash, so it cannot exceed it; with a typed fixed
    // amount it can, and the result said "Yes — it's within reach." while the
    // Plan step's own caption said "That's more than your £2,000 spare cash a
    // month."

    it('says No and names the shortfall when the amount is above spare cash', () => {
      const result = deriveResult(fixedAmount())!
      expect(result.fits).toBe(false)
      expect(result.isAffordable).toBe(false)
      expect(result.verdictText).toBe("No — that's a stretch.")
      expect(result.verdictSub).toBe('£5,000/month is £3,000 more than your spare cash.')
      // The reassuring line must not survive alongside a "No".
      expect(result.verdictSub).not.toMatch(/gets you there by/)
      // The timeline itself is kept, so the arithmetic stays visible.
      expect(result.headline).toContain('1\u00a0month')
      expect(result.subheadline).toBe("Saving £5,000/month, you'll reach £500 by then.")
    })

    it('offers the pause hint when pausing their own saving would close the gap', () => {
      // Regular saving is itself a committed outgoing, so £600/month of it
      // leaves £1,400 spare. £1,800 typed is then £400 short — well inside
      // the £600 they could stop paying themselves.
      const result = deriveResult(fixedAmount({ monthlyAmount: '1800', savingsMonthly: '600' }))!
      expect(result.spareCash).toBe(1400)
      expect(result.fits).toBe(false)
      expect(result.verdictSub).toBe(
        '£1,800/month is £400 more than your spare cash. It would fit if you paused the £600/month you currently save.',
      )
    })

    it('still says Yes when the amount exactly equals spare cash', () => {
      // The boundary is inclusive, as it is for goal-date saving and finance.
      const result = deriveResult(fixedAmount({ monthlyAmount: '2000' }))!
      expect(result.fits).toBe(true)
      expect(result.isAffordable).toBe(true)
      expect(result.verdictText).toBe("Yes — it's within reach.")
      expect(result.verdictSub).toBe('Saving £2,000/month gets you there by August 2026.')
    })

    it('leaves the copy untouched when the amount is £1 below spare cash', () => {
      const result = deriveResult(fixedAmount({ monthlyAmount: '1999' }))!
      expect(result.fits).toBe(true)
      expect(result.isAffordable).toBe(true)
      expect(result.verdictSub).toBe('Saving £1,999/month gets you there by August 2026.')
    })

    it('says No when outgoings leave no spare cash at all', () => {
      // £2,000 take-home fully committed to housing, and £200/month typed
      // anyway — money the budget says is not there.
      const result = deriveResult(fixedAmount({ housing: '2000', monthlyAmount: '200' }))!
      expect(result.spareCash).toBe(0)
      expect(result.isFeasible).toBe(true) // £200/month still reaches £500
      expect(result.fits).toBe(false)
      expect(result.isAffordable).toBe(false)
      expect(result.verdictText).toBe("No — that's a stretch.")
      expect(result.verdictSub).toContain('more than your spare cash')
    })

    it('names the shortfall ahead of the five-year cap when both apply', () => {
      // £100 spare cash and £200/month typed towards £20,000: 100 months, so
      // over the cap as well as over spare cash. The shortfall is the more
      // specific reason, so it is the one the verdict gives.
      const result = deriveResult(fixedAmount({ itemPrice: '20000', housing: '1900', monthlyAmount: '200' }))!
      expect(result.months).toBe(100)
      expect(result.fits).toBe(false)
      expect(result.verdictSub).toBe('£200/month is £100 more than your spare cash.')
      expect(result.verdictSub).not.toMatch(/over 5 years/)
    })

    it.each([
      ['zero', '0'],
      ['blank', ''],
    ])('leaves the %s-amount path on its existing "increase how much you save" copy', (_label, monthlyAmount) => {
      // Nothing saved means the target is never reached, so infeasibility —
      // not the shortfall — is still the thing to say, and it is checked first.
      const result = deriveResult(fixedAmount({ monthlyAmount }))!
      expect(result.isFeasible).toBe(false)
      expect(result.isAffordable).toBe(false)
      expect(result.verdictSub).toBe('Increase how much you save each month, or lower the price.')
      expect(result.headline).toBe('')
    })

    it('leaves percent mode alone, even at 100% of spare cash', () => {
      // The regression guard: a share of spare cash is fits-by-construction,
      // so the new condition must never fire here.
      const result = deriveResult(fixedAmount({ rateMode: 'percent', rate: 100 }))!
      expect(result.fits).toBe(true)
      expect(result.isAffordable).toBe(true)
      expect(result.verdictText).toBe("Yes — it's within reach.")
    })

    it("keeps #343's already-covered answer ahead of the new branch", () => {
      // Savings cover the price, so there is nothing to save at all — that
      // answer must win even with an unaffordable amount typed.
      const result = deriveResult(fixedAmount({ savings: '600' }))!
      expect(result.target).toBe(0)
      expect(result.isAffordable).toBe(true)
      expect(result.headline).toBe('You can afford it now')
      expect(result.verdictText).toBe("Yes — it's within reach.")
      expect(result.verdictSub).toBe("There's nothing left to save or borrow, so it needs nothing from your monthly budget.")
    })

    it('reaches the No verdict from the shared link in the issue', () => {
      // End to end through hydration, so the link cannot drift from the state
      // the unit cases build by hand.
      const state = hydrateStateFromUrl(
        '?goalId=holiday&mode=save&saveFlavor=duration&rateMode=amount&monthlyAmount=5000&itemPrice=500&takeHome=2000',
      )
      const result = deriveResult(state)!
      expect(result.fits).toBe(false)
      expect(result.verdictText).toBe("No — that's a stretch.")
      expect(result.verdictSub).toBe('£5,000/month is £3,000 more than your spare cash.')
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

    // The standard finance term slider (FINANCE_TERM_RANGE) starts at 1, so a
    // one-month plan is reachable from the UI and the subheadline has to say
    // "1 month", not "1 months" (#352). 2 is the plural boundary just above
    // it, and 60 is the slider's own maximum.
    it.each([
      [1, 'Financing £1,200 at 0% APR over 1 month.'],
      [2, 'Financing £1,200 at 0% APR over 2 months.'],
      [60, 'Financing £1,200 at 0% APR over 60 months.'],
    ])('writes the term in the singular at 1 month and the plural above it (term=%i)', (term, expected) => {
      const result = deriveResult(makeState({ mode: 'monthly', itemPrice: '1200', takeHome: '2500', term, growth: 0 }))
      expect(result?.subheadline).toBe(expected)
      expect(result?.subheadline).not.toContain('1 months')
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

    // #406: `coverMonths x essentials` multiplies pence values, so a cushion
    // the user has exactly filled came out as 4.5e-13 rather than 0 — a target
    // that is positive, so they were told to keep saving money they already
    // had. Rounding the gap to the penny before clamping fixes it; money is
    // only ever meaningful to the penny.
    describe('pence in the essentials leave no phantom target (#406)', () => {
      it.each([
        ['duration', 'duration'],
        ['goal date', 'goal'],
      ] as const)('is already covered, with no plan to show (%s flavour)', (_label, saveFlavor) => {
        const result = deriveResult(pennyCushion({ saveFlavor }))!

        // 3 * (650.45 + 210.30 + 300.15) - 3482.70 is 4.547e-13 unrounded.
        expect(result.grossTarget).toBeCloseTo(3482.7, 10)
        expect(result.target).toBe(0)
        expect(result.headline).toBe("You're already covered")
        expect(result.projection).toBeNull()
        expect(result.requiredTakeHomeMonthly).toBeNull()
        // Not "1 month — <date>", and not "£0/mo".
        expect(result.headline).not.toContain('month')
        expect(result.headline).not.toContain('£0')
      })

      it('is covered when the noise falls the other way too', () => {
        // 1234.56 + 99.99 * 3 overshoots; this one was already covered before
        // the fix, and must stay so.
        const result = deriveResult(
          pennyCushion({ housing: '1234.56', utilities: '99.99', groceries: '0', coverMonths: 3, savings: '4003.65' }),
        )!

        expect(result.target).toBe(0)
        expect(result.headline).toBe("You're already covered")
      })

      it('still counts a penny short as not covered', () => {
        const result = deriveResult(pennyCushion({ savings: '3482.69' }))!

        expect(result.target).toBe(0.01)
        expect(result.headline).not.toBe("You're already covered")
      })

      it("leaves a standard goal's sub-50p target exactly where it was", () => {
        // #335's case: 1000 - 999.60 must still be 0.4, not rounded away.
        const result = deriveResult(makeState({ goalId: 'big', itemPrice: '1000', savings: '999.60', takeHome: '2000' }))!

        expect(result.target).toBe(0.4)
      })

      it('leaves whole-pound inputs exactly where they were', () => {
        const result = deriveResult(pennyCushion({ housing: '1000', utilities: '0', groceries: '0', coverMonths: 3, savings: '2000' }))!

        expect(result.grossTarget).toBe(3000)
        expect(result.target).toBe(1000)
      })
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
      // Nothing is set aside yet and the fund is 3 months, so one month is a
      // genuine step towards it (#357).
      expect(result?.verdictSub).toBe(
        'The full 3-month fund is a way off — start with a 1-month cushion of £1,000 as your first milestone.',
      )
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

  describe('requiredTakeHomeMonthly (the take-home behind the gap and its pay rise)', () => {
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

    describe('for a fixed-amount save (#392)', () => {
      it('is outgoings plus the amount, so a plan judged "No" has a gap to close', () => {
        const result = deriveResult(fixedAmountNo())!
        expect(result.isAffordable).toBe(false)
        expect(result.requiredTakeHomeMonthly).toBe(1500)
      })

      it('matches the same plan entered as "save by a date"', () => {
        const byDate = deriveResult(fixedAmountNo({ saveFlavor: 'goal', goalMonths: 4 }))!
        expect(byDate.contribution).toBeCloseTo(1500, 6)
        expect(deriveResult(fixedAmountNo())!.requiredTakeHomeMonthly).toBeCloseTo(byDate.requiredTakeHomeMonthly!, 6)
      })

      it('sits within take-home when the amount fits spare cash', () => {
        const result = deriveResult(fixedAmountNo({ monthlyAmount: '250', itemPrice: '2000' }))!
        expect(result.isAffordable).toBe(true)
        expect(result.requiredTakeHomeMonthly).toBe(250)
        expect(result.requiredTakeHomeMonthly!).toBeLessThanOrEqual(1000)
      })

      it('adds back regular saving and outgoings, as spare cash takes them off', () => {
        const result = deriveResult(fixedAmountNo({ housing: '400', utilities: '100', savingsMonthly: '200' }))!
        // Spare cash £300; the plan needs £1,500 on top of £700 committed.
        expect(result.spareCash).toBe(300)
        expect(result.requiredTakeHomeMonthly).toBe(2200)
      })

      it('lands exactly on take-home when the amount equals spare cash', () => {
        const result = deriveResult(fixedAmountNo({ monthlyAmount: '1000' }))!
        expect(result.fits).toBe(true)
        expect(result.isAffordable).toBe(true)
        expect(result.requiredTakeHomeMonthly).toBe(1000)
      })

      it('sits a penny over take-home when the amount is 1p above spare cash', () => {
        const result = deriveResult(fixedAmountNo({ monthlyAmount: '1000.01' }))!
        expect(result.isAffordable).toBe(false)
        expect(result.requiredTakeHomeMonthly).toBeCloseTo(1000.01, 6)
      })

      it.each([
        ['£0', '0'],
        ['blank', ''],
      ])('is null for an amount of %s, which never reaches the target', (_label, monthlyAmount) => {
        expect(deriveResult(fixedAmountNo({ monthlyAmount }))?.requiredTakeHomeMonthly).toBeNull()
      })

      it('is null when the plan runs past the 60-month cap, which no income shortens', () => {
        // £6,000 at £100/month is exactly 60 months; at £99/month it is 61.
        expect(deriveResult(fixedAmountNo({ monthlyAmount: '100' }))?.requiredTakeHomeMonthly).toBe(100)
        const tooLong = deriveResult(fixedAmountNo({ monthlyAmount: '99' }))!
        expect(tooLong.months).toBe(61)
        expect(tooLong.isAffordable).toBe(false)
        expect(tooLong.requiredTakeHomeMonthly).toBeNull()
      })

      it('is the same in salary mode, which the pay rise reverses to a gross salary', () => {
        const result = deriveResult(fixedAmountNo({ takeHomeMode: 'salary', grossSalary: '15000', takeHome: '1000' }))!
        expect(result.requiredTakeHomeMonthly).toBe(1500)
      })

      it("is null for the emergency fund's fixed amount, whose verdict reads only the timeline", () => {
        const result = deriveResult(emergency({ saveFlavor: 'duration', rateMode: 'amount', monthlyAmount: '5000' }))!
        // £5,000/month against £1,500 spare cash, yet still "Yes" (#403): no gap to show.
        expect(result.fits).toBe(false)
        expect(result.isAffordable).toBe(true)
        expect(result.requiredTakeHomeMonthly).toBeNull()
      })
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

  describe('the emergency fund is saving whatever mode says (#342)', () => {
    // `isDuration`/`isGoal` both required `mode === 'save'`, so an emergency
    // state carrying `mode: 'monthly'` matched neither and fell into the
    // finance `else`: `paymentForFinance` quoted a loan repayment, with a term,
    // an APR and interest, under copy that called it saving.

    it.each([
      ['duration', 'duration'],
      ['goal date', 'goal'],
    ] as const)('gives the same result in monthly mode as in save mode (%s flavour)', (_label, saveFlavor) => {
      const asSave = deriveResult(emergency({ mode: 'save', saveFlavor }))!
      const asMonthly = deriveResult(emergency({ mode: 'monthly', saveFlavor }))!
      expect(asMonthly).toEqual(asSave)
    })

    it('is the expected saving plan for the state behind the repro link', () => {
      // £2,500 take-home less £1,000 housing is £1,500 spare; 25% of that is
      // £375/month towards a £3,000 cushion — 8 months, not the £292/month
      // over 12 the finance formula produced.
      const result = deriveResult(emergency({ mode: 'monthly', saveFlavor: 'duration' }))!
      expect(result.contribution).toBe(375)
      expect(result.months).toBe(8)
      expect(result.subheadline).toContain('Saving £375/month')
      expect(result.headline).toContain('8\u00a0months')
    })

    it.each([
      ['duration, save', 'duration', 'save'],
      ['duration, monthly', 'duration', 'monthly'],
      ['goal, save', 'goal', 'save'],
      ['goal, monthly', 'goal', 'monthly'],
    ] as const)('leaves totalCost and interestPaid undefined (%s)', (_label, saveFlavor, mode) => {
      // A cushion is never borrowed, so no emergency result may carry either.
      const result = deriveResult(emergency({ mode, saveFlavor }))!
      expect(result.totalCost).toBeUndefined()
      expect(result.interestPaid).toBeUndefined()
    })

    it('reaches the saving plan from the shared link in the issue', () => {
      // End to end: hydration forces the mode back, and the maths guard means
      // the result would be right even if it had not.
      const state = hydrateStateFromUrl(
        '?goalId=emergency&takeHome=2500&housing=1000&coverMonths=3&term=12&saveFlavor=duration&rate=25&mode=monthly&growth=30',
      )
      expect(state.mode).toBe('save')
      const result = deriveResult(state)!
      expect(result.totalCost).toBeUndefined()
      expect(result.interestPaid).toBeUndefined()
      expect(result.subheadline).toMatch(/Saving £\d+\/month, you'll have your 3-month cushion/)
      // The 30% growth was clamped to the savings slider's 20%, so the plan is
      // quicker than the 0%-growth 8 months rather than a financed 12.
      expect(result.months).toBeLessThan(12)
      expect(result.contribution).toBe(375)
    })

    it('leaves a real finance goal on the finance formula', () => {
      // The regression guard: only the emergency fund is forced onto saving.
      const result = deriveResult(makeState({ goalId: 'big', mode: 'monthly', itemPrice: '1200', takeHome: '2500', term: 12, growth: 0 }))!
      expect(result.totalCost).toBeCloseTo(1200, 6)
      expect(result.interestPaid).toBeCloseTo(0, 6)
      expect(result.subheadline).toContain('Financing')
    })
  })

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

  // #420: a name of only spaces is truthy, so it used to win over the
  // fallback and the row rendered as "    — £1,000", looking blank.
  it.each([
    [' ', 'one space'],
    ['   ', 'several spaces'],
    ['\t', 'a tab'],
    ['\n', 'a newline'],
  ])('falls back to the goal name for a name of only whitespace (%s)', (itemName) => {
    const result = deriveResult(makeState({ goalId: 'big', itemName, itemPrice: '1000', takeHome }))
    expect(result?.goalRowValue).toBe('Big purchase — £1,000')
  })

  it('shows a padded name without its padding', () => {
    const result = deriveResult(makeState({ goalId: 'big', itemName: '  Sofa  ', itemPrice: '1000', takeHome }))
    expect(result?.goalRowValue).toBe('Sofa — £1,000')
  })

  it('leaves a long name as it is, padding aside', () => {
    const long = 'Dining table and six matching upholstered chairs'
    expect(deriveResult(makeState({ goalId: 'big', itemName: long, itemPrice: '1000', takeHome }))?.goalRowValue).toBe(`${long} — £1,000`)
    expect(deriveResult(makeState({ goalId: 'big', itemName: ` ${long} `, itemPrice: '1000', takeHome }))?.goalRowValue).toBe(
      `${long} — £1,000`,
    )
  })

  it('falls back through a whitespace-only name from a shared link too', () => {
    // The repro: /?goalId=big&itemName=%20%20%20&itemPrice=1000&takeHome=2000
    const state = hydrateStateFromUrl('?goalId=big&itemName=%20%20%20&itemPrice=1000&takeHome=2000')
    expect(state.itemName).toBe('   ')
    expect(deriveResult(state)?.goalRowValue).toBe('Big purchase — £1,000')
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

  describe('a sub-50p shortfall never reads as £0 (#335)', () => {
    // `fmt` rounds to whole pounds, so a commitment that missed spare cash by
    // under 50p gave "No — that's a stretch." above "… is £0 more than your
    // spare cash". Every flow that quotes a shortfall is checked here, through
    // deriveResult rather than the copy helper, so the repro links in the
    // issue are what is actually pinned.

    it('goal-date saving: the repro link from the issue', () => {
      // £6,005 over 12 months is £500.4167/month against £500.20 spare cash —
      // a 21.67p gap. The link is ?goalId=holiday&mode=save&saveFlavor=goal
      // &itemPrice=6005&takeHome=500.20&goalMonths=12&growth=0.
      const result = deriveResult(
        makeState({
          goalId: 'holiday',
          mode: 'save',
          saveFlavor: 'goal',
          itemPrice: '6005',
          takeHome: '500.20',
          goalMonths: 12,
          growth: 0,
        }),
      )!
      expect(result.fits).toBe(false)
      expect(result.verdictText).toBe("No — that's a stretch.")
      expect(result.verdictSub).toBe('£500/month is £1 more than your spare cash.')
      expect(result.verdictSub).not.toContain('£0 more')
    })

    it('finance: the same shortfall on a monthly plan', () => {
      const result = deriveResult(
        makeState({ goalId: 'big', mode: 'monthly', itemPrice: '6005', takeHome: '500.20', term: 12, growth: 0 }),
      )!
      expect(result.fits).toBe(false)
      expect(result.verdictText).toBe("No — that's a stretch.")
      expect(result.verdictSub).toBe('£500/month is £1 more than your spare cash.')
      expect(result.verdictSub).not.toContain('£0 more')
    })

    it("the emergency fund's goal-date wording, which has its own sentence", () => {
      // Essentials of £500.20/month, a 12-month cushion (£6,002.40) wanted in
      // 12 months: £500.20/month needed against £499.80 spare cash — a 40p gap.
      const result = deriveResult(
        makeState({
          goalId: 'emergency',
          mode: 'save',
          saveFlavor: 'goal',
          takeHome: '1000',
          housing: '500.20',
          coverMonths: 12,
          goalMonths: 12,
          growth: 0,
        }),
      )!
      expect(result.fits).toBe(false)
      expect(result.verdictSub).toContain('more than your spare cash — a later date needs less each month.')
      expect(result.verdictSub).not.toContain('£0 more')
      expect(result.verdictSub).toContain('is £1 more')
    })

    it('leaves a whole-pound shortfall exactly as it reads today', () => {
      // The guard against over-zealous rounding: £1,000/month against £500
      // spare cash is a clean £500 gap, and must still say so.
      const result = deriveResult(makeState({ goalId: 'big', mode: 'monthly', itemPrice: '12000', takeHome: '500', term: 12, growth: 0 }))!
      expect(result.verdictSub).toBe('£1,000/month is £500 more than your spare cash.')
    })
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
    expect(result?.headline).toContain('1\u00a0month')
    expect(result?.headline).not.toContain('1\u00a0months')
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
    expect(result?.headline).toContain('1\u00a0month')
    expect(result?.headline).not.toContain('1\u00a0months')
  })

  // #361: at 320px "3 months — February 2027" broke over four lines with the
  // dash alone on one. Both how-long headlines now break only after the dash.
  it.each([
    ['a how-long saving plan', { goalId: 'big' as const, itemPrice: '1000', monthlyAmount: '100' }],
    ['the emergency fund', { goalId: 'emergency' as const, housing: '500', coverMonths: 3, monthlyAmount: '100' }],
  ])('joins the dash to the words before it in %s’s headline', (_name, overrides) => {
    const result = deriveResult(makeState({ mode: 'save', saveFlavor: 'duration', takeHome: '2000', rateMode: 'amount', ...overrides }))
    const headline = result?.headline ?? ''

    // A no-break space before the dash, so it can't start a line.
    expect(headline).toMatch(/\d\u00a0months\u00a0— /)
    // The only ordinary space is the one after the dash: the one place it may
    // break, into "N months —" and "Month Year".
    expect(headline.split(' ')).toHaveLength(2)
    expect(headline.split(' ')[0].endsWith('—')).toBe(true)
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
      expect(result.headline).toBe('1\u00a0month\u00a0— August\u00a02026')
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

/**
 * A "how long?" plan saving £100/month at 0% growth towards a price of
 * `months` × £100, so it finishes in exactly `months` months — in either rate
 * mode. Percent mode gets there as 100% of £100 spare cash; fixed-amount mode
 * types the £100 against £2,000 spare cash, so it always fits.
 */
const plainPlan = (rateMode: CalculatorState['rateMode'], months: number) =>
  makeState({
    goalId: 'big',
    mode: 'save',
    saveFlavor: 'duration',
    rateMode,
    itemPrice: String(months * 100),
    growth: 0,
    ...(rateMode === 'percent' ? { takeHome: '100', rate: 100 } : { takeHome: '2000', monthlyAmount: '100' }),
  })

/** #381's repro link: a fixed £1/month towards `itemPrice`, so the plan takes exactly `itemPrice` months. */
const poundAMonthLink = (itemPrice: number) =>
  `?goalId=big&mode=save&saveFlavor=duration&rateMode=amount&monthlyAmount=1&itemPrice=${itemPrice}&takeHome=2000`

/** #357's repro budget: an emergency fund on £2,000 take-home with £1,000 housing, saved as a share of spare cash at 0% growth. */
const slowCushion = (overrides: Partial<CalculatorState>) =>
  makeState({
    goalId: 'emergency',
    mode: 'save',
    saveFlavor: 'duration',
    rateMode: 'percent',
    takeHome: '2000',
    housing: '1000',
    growth: 0,
    ...overrides,
  })

describe('deriveResult — saving plans at the 600-month and 5-year limits', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 6, 15)) // 15 July 2026
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('a plan finishing in exactly month 600 is reachable (#381)', () => {
    it('reads £600 at £1/month as 600 months, with the over-5-years sub', () => {
      const result = deriveResult(hydrateStateFromUrl(poundAMonthLink(600)))!
      expect(result.isFeasible).toBe(true)
      expect(result.months).toBe(600)
      expect(result.headline).toBe('600\u00a0months\u00a0— July\u00a02076')
      expect(result.subheadline).toBe("Saving £1/month, you'll reach £600 by then.")
      expect(result.verdictSub).toBe("That's over 5 years — try saving more each month.")
      expect(result.verdictSub).not.toMatch(/lower the price/)
      expect(result.isAffordable).toBe(false)
      expect(result.projection).not.toBeNull()
    })

    it('keeps 599 months feasible and calls £601 never reachable', () => {
      expect(deriveResult(hydrateStateFromUrl(poundAMonthLink(599)))!.headline).toBe('599\u00a0months\u00a0— June\u00a02076')
      const past = deriveResult(hydrateStateFromUrl(poundAMonthLink(601)))!
      expect(past.isFeasible).toBe(false)
      expect(past.headline).toBe('')
      expect(past.verdictSub).toBe('Increase how much you save each month, or lower the price.')
    })
  })

  describe('the over-5-years advice names the control the user set (#382)', () => {
    it.each([
      ['percent', 'try saving a bigger share each month'],
      ['amount', 'try saving more each month'],
    ] as const)('in %s mode, says "%s" past 60 months', (rateMode, advice) => {
      for (const months of [61, 599]) {
        const result = deriveResult(plainPlan(rateMode, months))!
        expect(result.months).toBe(months)
        expect(result.isFeasible).toBe(true)
        expect(result.isAffordable).toBe(false)
        expect(result.verdictSub).toBe(`That's over 5 years — ${advice}.`)
      }
    })

    it('never mentions a share in fixed-amount mode', () => {
      for (const months of [61, 599, 600]) {
        expect(deriveResult(plainPlan('amount', months))!.verdictSub).not.toMatch(/share/)
      }
    })

    it.each(['percent', 'amount'] as const)('leaves a plan of exactly 60 months on the within-cap sentence (%s)', (rateMode) => {
      const result = deriveResult(plainPlan(rateMode, 60))!
      expect(result.months).toBe(60)
      expect(result.isAffordable).toBe(true)
      expect(result.verdictSub).toBe('Saving £100/month gets you there by July 2031.')
    })

    it.each(['percent', 'amount'] as const)('leaves the never-reachable sentence unchanged (%s)', (rateMode) => {
      const result = deriveResult(plainPlan(rateMode, 601))!
      expect(result.isFeasible).toBe(false)
      expect(result.verdictSub).toBe('Increase how much you save each month, or lower the price.')
    })
  })

  describe("the emergency fund's milestone is a step it hasn't reached yet (#357)", () => {
    it('offers no 1-month milestone when one month is the whole fund', () => {
      // £10/month (1% of £1,000 spare) towards a £1,000 fund: 100 months.
      const result = deriveResult(slowCushion({ coverMonths: 1, rate: 1 }))!
      expect(result.months).toBe(100)
      expect(result.verdictSub).toBe(
        'At this rate your 1-month cushion is a way off — saving a bigger share each month gets you there sooner.',
      )
      expect(result.verdictSub).not.toMatch(/milestone/)
    })

    it('offers no 1-month milestone on a never-reachable 1-month fund', () => {
      // 50p/month (1% of £50 spare) towards £1,950: past 600 months.
      const result = deriveResult(slowCushion({ housing: '1950', coverMonths: 1, rate: 1 }))!
      expect(result.isFeasible).toBe(false)
      expect(result.verdictSub).toBe(
        'At this rate your 1-month cushion is out of reach — saving a bigger share each month is what gets you there.',
      )
      expect(result.verdictSub).not.toMatch(/milestone/)
    })

    it('loads the repro link and suggests the next month up from what is set aside', () => {
      // £3,000 set aside on £1,000/month essentials is 3 months already; £50 a
      // month towards the remaining £9,000 is 180 months.
      const result = deriveResult(
        hydrateStateFromUrl(
          '?goalId=emergency&mode=save&saveFlavor=duration&takeHome=2000&housing=1000&savings=3000&coverMonths=12&rate=5',
        ),
      )!
      expect(result.months).toBe(180)
      expect(result.verdictSub).toBe(
        'The full 12-month fund is a way off — topping up to a 4-month cushion of £4,000 is your next milestone.',
      )
      expect(result.verdictSub).not.toMatch(/1-month cushion/)
    })

    it.each([
      // £50/month (5% of £1,000 spare) leaves £11,000 or so to go: over 200 months.
      ['exactly one month set aside', '1000', 5, 2, '£2,000'],
      ['a penny short of one month', '999.99', 5, 1, '£1,000'],
      // £10/month (1%) towards the last £1,000.01: 101 months.
      ['a penny short of eleven months', '10999.99', 1, 11, '£11,000'],
    ])('counts whole months set aside to the penny (%s)', (_label, savings, rate, milestone, amount) => {
      const result = deriveResult(slowCushion({ coverMonths: 12, rate, savings }))!
      expect(result.isFeasible).toBe(true)
      expect(result.months).toBeGreaterThan(60)
      expect(result.verdictSub).toContain(`a ${milestone}-month cushion of ${amount}`)
      expect(result.verdictSub).toContain(milestone === 1 ? 'first milestone' : 'next milestone')
    })

    it('counts a whole month set aside when the pound figures would divide to just under it', () => {
      // £3,000.24 / £1,000.08 divides to 2.9999999999999996 in floating point,
      // though it is exactly three months.
      const result = deriveResult(slowCushion({ housing: '1000.08', savings: '3000.24', coverMonths: 12, rate: 5 }))!
      expect(result.months).toBeGreaterThan(60)
      expect(result.verdictSub).toContain('a 4-month cushion of £4,000')
    })

    it('drops the milestone once savings are within a month of the fund', () => {
      // £11,000 of a £12,000 fund: the next whole month would be the fund itself.
      const result = deriveResult(slowCushion({ coverMonths: 12, rate: 1, savings: '11000' }))!
      expect(result.months).toBe(100)
      expect(result.verdictSub).toBe(
        'At this rate your 12-month cushion is a way off — saving a bigger share each month gets you there sooner.',
      )
    })

    it('still starts a 12-month fund with £0 set aside at a 1-month cushion', () => {
      // £50/month towards £12,000: 240 months.
      const result = deriveResult(slowCushion({ coverMonths: 12, rate: 5 }))!
      expect(result.months).toBe(240)
      expect(result.verdictSub).toBe(
        'The full 12-month fund is a way off — start with a 1-month cushion of £1,000 as your first milestone.',
      )
    })

    it.each([
      ['£0 set aside', '0', 'Set aside whatever you can each month — even £1,999 (a 1-month cushion) is a solid first milestone.'],
      [
        '£3,000 set aside',
        '3000',
        'Set aside whatever you can each month — even topping up to £3,998 (a 2-month cushion) is a solid next milestone.',
      ],
      [
        'within a month of the fund',
        '21989',
        'At this rate your 12-month cushion is out of reach — saving a bigger share each month is what gets you there.',
      ],
    ])('applies the same rule on a never-reachable fund (%s)', (_label, savings, expected) => {
      // £1 spare at 1% is a penny a month towards a £23,988 fund.
      const result = deriveResult(slowCushion({ housing: '1999', coverMonths: 12, rate: 1, savings }))!
      expect(result.isFeasible).toBe(false)
      expect(result.verdictSub).toBe(expected)
    })

    it('tells a fixed-amount saver to save more, not a bigger share', () => {
      const result = deriveResult(slowCushion({ coverMonths: 1, rateMode: 'amount', monthlyAmount: '10' }))!
      expect(result.months).toBe(100)
      expect(result.verdictSub).toBe('At this rate your 1-month cushion is a way off — saving more each month gets you there sooner.')
    })

    it('keeps the £0-spare-cash wording ahead of the milestone (#356)', () => {
      const result = deriveResult(slowCushion({ housing: '2000', coverMonths: 1, savings: '500' }))!
      expect(result.verdictSub).toContain("there's nothing left to save from")
    })

    it('leaves the verdict, headline and projection as they were', () => {
      const result = deriveResult(slowCushion({ coverMonths: 1, rate: 1 }))!
      expect(result.isAffordable).toBe(false)
      expect(result.verdictText).toBe('This one will take time.')
      expect(result.headline).toBe('100\u00a0months\u00a0— November\u00a02034')
      expect(result.projection).not.toBeNull()
    })

    it.each([
      [1, '0'],
      [1, '999.99'],
      [12, '0'],
      [12, '3000'],
      [12, '11000'],
      [12, '11999.99'],
    ])('never writes NaN, Infinity or a negative figure (coverMonths %i, £%s set aside)', (coverMonths, savings) => {
      for (const housing of ['1000', '1999']) {
        const result = deriveResult(slowCushion({ housing, coverMonths, rate: 1, savings }))!
        const copy = [result.headline, result.subheadline, result.verdictText, result.verdictSub].join(' ')
        expect(copy).not.toMatch(/NaN|Infinity|£-|-£/)
      }
    })
  })
})

// #443: the "Close the gap" panel leads with the extra spare cash a month a
// "No" needs. It is the verdict's own comparison read the other way round, so
// these pin that the two can never disagree, at the boundaries included.

/** The issue's repro: a £4,500 watch on £3,200 take-home, £2,150 out and £750 already saved each month, at 100% of spare cash and 4%. */
const tudorWatch = (overrides: Partial<CalculatorState> = {}) =>
  makeState({
    goalId: 'luxury',
    mode: 'save',
    saveFlavor: 'duration',
    itemName: 'Tudor Watch',
    itemPrice: '4500',
    takeHome: '3200',
    housing: '2150',
    savingsMonthly: '750',
    rateMode: 'percent',
    rate: 100,
    growth: 4,
    ...overrides,
  })

/** £6,000 at 50% with nothing spare beyond £60 a month: it needs £200 spare cash to finish in 60 months. */
const slowShare = (overrides: Partial<CalculatorState> = {}) =>
  makeState({ goalId: 'holiday', itemPrice: '6000', takeHome: '2000', housing: '1940', rate: 50, growth: 0, ...overrides })

describe('deriveResult — the gap to close (#443)', () => {
  describe('the Tudor Watch repro', () => {
    it('has no gap, so no panel, and its verdict and headline are as before', () => {
      const result = deriveResult(tudorWatch())!
      expect(result.gap).toBeNull()
      expect(result.isAffordable).toBe(true)
      expect(result.verdictText).toBe("Yes — it's within reach.")
      expect(result.months).toBe(15)
      expect(result.headline).toMatch(/^15 months — /)
      expect(result.spareCash).toBe(300)
      expect(result.contribution).toBe(300)
    })
  })

  describe('a share-of-spare-cash plan', () => {
    it('that cannot finish within 60 months has a gap of the spare cash needed less spare cash now, to the penny', () => {
      const result = deriveResult(slowShare())!
      expect(result.isAffordable).toBe(false)
      expect(result.months).toBeGreaterThan(60)
      // £200 spare cash needed, £60 there now.
      expect(result.gap?.monthly).toBe(140)
      expect(result.gap?.monthly).toBe(Math.round((result.requiredTakeHomeMonthly! - 2000) * 100) / 100)
      expect(result.gap?.yardstick).toEqual({ kind: 'withinCap', ratePct: 50, capMonths: 60 })
    })

    it('keeps the pennies of a gap that is not a whole number of pounds', () => {
      // At 4% the spare cash needed is the annuity figure rounded up to a penny.
      const result = deriveResult(slowShare({ growth: 3 }))!
      expect(result.requiredTakeHomeMonthly).toBe(2125.63)
      expect(result.gap?.monthly).toBe(125.63)
    })

    it('that finishes within 60 months has no gap, at any share', () => {
      for (const rate of [10, 25, 50, 100]) {
        expect(deriveResult(slowShare({ housing: '0', rate }))!.gap, `${rate}%`).toBeNull()
      }
    })

    it('that finishes in exactly 60 months has no gap, and a penny less spare cash has a 1p gap', () => {
      // £6,000 at 100% and 0%: £100 spare cash is exactly 60 months.
      const exact = deriveResult(slowShare({ rate: 100, housing: '1900' }))!
      expect(exact.months).toBe(60)
      expect(exact.gap).toBeNull()

      const pennyShort = deriveResult(slowShare({ rate: 100, housing: '1900.01' }))!
      expect(pennyShort.isAffordable).toBe(false)
      expect(pennyShort.gap?.monthly).toBe(0.01)
    })

    it('with nothing spare includes getting spare cash back to £0 (#356)', () => {
      const result = deriveResult(slowShare({ housing: '2300' }))!
      // £300 over budget, then the £200 the plan needs.
      expect(result.gap?.monthly).toBe(500)
      expect(result.gap?.overCommitted).toBe(300)
    })

    it('has no gap at a 0% share, where no spare cash would help', () => {
      const result = deriveResult(slowShare({ rate: 0 }))!
      expect(result.isAffordable).toBe(false)
      expect(result.gap).toBeNull()
    })
  })

  describe('a plan with a monthly figure of its own', () => {
    it('a fixed amount £150 over spare cash has a £150 gap, the figure the verdict names', () => {
      const result = deriveResult(fixedAmountNo({ monthlyAmount: '1150' }))!
      expect(result.isAffordable).toBe(false)
      expect(result.verdictSub).toBe('£1,150/month is £150 more than your spare cash.')
      expect(result.gap?.monthly).toBe(150)
      expect(result.gap?.yardstick).toEqual({ kind: 'plan', monthly: 1150 })
    })

    it('a goal-date plan has the gap its verdict names', () => {
      // £6,000 in 4 months at 0% is £1,500 a month against £1,000 spare cash.
      const result = deriveResult(fixedAmountNo({ saveFlavor: 'goal', goalMonths: 4 }))!
      expect(result.verdictSub).toMatch(/is £500 more than your spare cash\./)
      expect(result.gap?.monthly).toBe(500)
      expect(result.gap?.yardstick).toEqual({ kind: 'plan', monthly: 1500 })
    })

    it('a finance plan has the gap its verdict names', () => {
      // £2,400 over 12 months at 0% is £200 a month against £150 spare cash.
      const result = deriveResult(makeState({ mode: 'monthly', itemPrice: '2400', takeHome: '1000', housing: '850', term: 12, growth: 0 }))!
      expect(result.verdictSub).toMatch(/^£200\/month is £50 more than your spare cash\./)
      expect(result.gap?.monthly).toBe(50)
      expect(result.gap?.yardstick).toEqual({ kind: 'plan', monthly: 200 })
    })

    it('agrees with the verdict about a gap that rounds near a half pound', () => {
      // The shortfall is £149.496 before pence: the verdict and the gap both read it as £149.50, so both say £150.
      const result = deriveResult(fixedAmountNo({ monthlyAmount: '1149.496' }))!
      expect(result.gap?.monthly).toBe(149.5)
      expect(result.verdictSub).toBe('£1,149/month is £150 more than your spare cash.')
    })

    it('has no gap when it fits exactly, and a 1p gap a penny over', () => {
      expect(deriveResult(fixedAmountNo({ monthlyAmount: '1000' }))!.gap).toBeNull()
      expect(deriveResult(fixedAmountNo({ monthlyAmount: '1000.01' }))!.gap?.monthly).toBe(0.01)
      // Pence outgoings that exactly use up the difference still fit (#388).
      expect(deriveResult(fixedAmountNo({ monthlyAmount: '899.93', housing: '100.07' }))!.gap).toBeNull()
    })

    it('has no gap for a fixed amount past the 5-year cap, which more spare cash would not shorten', () => {
      const tooLong = deriveResult(fixedAmountNo({ monthlyAmount: '99' }))!
      expect(tooLong.isAffordable).toBe(false)
      expect(tooLong.gap).toBeNull()
    })

    it('includes getting spare cash back to £0 when outgoings exceed take-home', () => {
      const result = deriveResult(fixedAmountNo({ saveFlavor: 'goal', goalMonths: 4, housing: '1200', savingsMonthly: '50' }))!
      // £250 over budget, then the £1,500 a month the date needs.
      expect(result.gap?.monthly).toBe(1750)
      expect(result.gap?.overCommitted).toBe(250)
      expect(result.gap?.essentials).toBe(1200)
      expect(result.gap?.regularSaving).toBe(50)
    })

    it('carries the take-home the plan needs, for the pay rise', () => {
      const result = deriveResult(fixedAmountNo({ housing: '400' }))!
      expect(result.gap?.requiredTakeHomeMonthly).toBe(result.requiredTakeHomeMonthly)
    })
  })

  describe('the emergency fund keeps its rule', () => {
    it('has a gap for a goal date it cannot reach', () => {
      // A £3,000 cushion in 2 months is £1,500 a month against £1,500 spare: it fits. In 1 month it is £3,000.
      expect(deriveResult(emergency({ saveFlavor: 'goal', goalMonths: 2 }))!.gap).toBeNull()
      const result = deriveResult(emergency({ saveFlavor: 'goal', goalMonths: 1 }))!
      expect(result.isAffordable).toBe(false)
      expect(result.gap?.monthly).toBe(1500)
    })

    it('has none for a fixed amount, which no required take-home reverses', () => {
      expect(deriveResult(emergency({ saveFlavor: 'duration', rateMode: 'amount', monthlyAmount: '5000' }))!.gap).toBeNull()
    })
  })

  it('has no gap when savings already cover the price', () => {
    expect(deriveResult(fixedAmountNo({ savings: '6000' }))!.gap).toBeNull()
  })

  it('is the same in salary mode, read from the stored take-home', () => {
    const result = deriveResult(fixedAmountNo({ takeHomeMode: 'salary', grossSalary: '15000', takeHome: '1000' }))!
    expect(result.gap?.monthly).toBe(500)
  })

  // Every mode with no gap shows no panel, and every mode with one says "No".
  it.each([
    ['share of spare cash', { saveFlavor: 'duration', rateMode: 'percent', rate: 30 }],
    ['fixed amount', { saveFlavor: 'duration', rateMode: 'amount', monthlyAmount: '700' }],
    ['goal date', { saveFlavor: 'goal', goalMonths: 18 }],
    ['finance', { mode: 'monthly', term: 24, growth: 6 }],
  ] as const)('a %s plan has a gap exactly when its verdict is "No"', (_label, plan) => {
    for (const housing of ['0', '300', '600', '640', '660', '690', '700', '900', '1100']) {
      const result = deriveResult(fixedAmountNo({ ...plan, itemPrice: '9000', housing }))!
      expect(result.gap !== null, `housing £${housing}`).toBe(!result.isAffordable)
    }
  })
})
