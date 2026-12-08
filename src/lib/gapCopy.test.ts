import { describe, it, expect } from 'vitest'
import {
  afterDeductions,
  earnItWording,
  freeItUpLine,
  gapFigure,
  medianLine,
  plateauNote,
  roundSalary,
  taperNote,
  yardstickLine,
} from './gapCopy'
import { fmt, roundPence } from './calculations'
import { salaryFlip, type CurrentPay, type SalaryFlip } from './reverse'
import { netFromGross } from './salary'
import { NO_DEDUCTIONS, type PayProfile } from './deductions'
import type { TaxYear } from './taxYears'
import type { SpareCashGap } from './gap'
import { FIVE_PENCE_TAPER_TAX_YEAR, STEEP_TAPER_TAX_YEAR } from '../test/taxYearFixtures'

// The "Close the gap" panel's words (#443). The "or earn it" route must give
// the same pay rise the old "Flip it" panel's PAY RISE NEEDED row gave for
// the same inputs, so `payRiseBefore` below is that row's logic, frozen as it
// was, and the sweeps compare the two across salaries and gaps. Figures the
// old panel's tests pinned are pinned here too.

/** Current pay as take-home mode reports it. */
const takeHome = (takeHomeMonthly: number): CurrentPay => ({ kind: 'takehome', takeHomeMonthly })

/** Current pay as salary mode reports it. */
const salary = (grossAnnual: number): CurrentPay => ({ kind: 'salary', grossAnnual })

/** A month's take-home on `gross` a year. */
const monthlyNet = (gross: number, year?: TaxYear, profile?: PayProfile) => netFromGross(gross, year, profile) / 12

/** The old panel's PAY RISE NEEDED value, as it was worked out before #443 (#358's rounding). */
function payRiseBefore(flip: SalaryFlip, current: CurrentPay): string {
  if (flip.currentGross === null || flip.grossGap === null) throw new Error('expected a single current salary')
  const shownCurrent = current.kind === 'salary' ? Math.round(flip.currentGross) : roundSalary(flip.currentGross)
  const rise = roundSalary(flip.currentGross + flip.grossGap) - shownCurrent
  return rise > 0 ? `${fmt(rise)}/yr` : 'under £100/yr'
}

/** The pay rise the "or earn it" sentence quotes. */
function payRiseNow(sentence: string): string {
  const match = /(under £100\/yr|£[\d,]+\/yr)/.exec(sentence)
  if (!match) throw new Error(`No pay rise in "${sentence}"`)
  return match[1]
}

/** The flip and the "or earn it" wording for a required take-home, as the panel builds them. */
function earnIt(required: number, current: CurrentPay, year?: TaxYear, profile: PayProfile = NO_DEDUCTIONS) {
  const flip = salaryFlip(required, current, year, profile)
  return { flip, ...earnItWording(flip, current, profile) }
}

/** A gap, with the fields a test doesn't care about filled in. */
const gapOf = (overrides: Partial<SpareCashGap> = {}): SpareCashGap => ({
  monthly: 150,
  yardstick: { kind: 'plan', monthly: 650 },
  overCommitted: 0,
  essentials: 1200,
  regularSaving: 300,
  requiredTakeHomeMonthly: 2150,
  ...overrides,
})

const PLAN_2: PayProfile = { studentPlan: 'plan2', postgradLoan: false, pension: null }

describe('gapFigure', () => {
  it('shows the gap to the pound', () => {
    expect(gapFigure(gapOf({ monthly: 150 }))).toBe('£150/month')
    expect(gapFigure(gapOf({ monthly: 1234.4 }))).toBe('£1,234/month')
  })

  it('never reads £0: a gap of pennies is at least £1 (#335)', () => {
    expect(gapFigure(gapOf({ monthly: 0.01 }))).toBe('£1/month')
    expect(gapFigure(gapOf({ monthly: 0.49 }))).toBe('£1/month')
  })
})

describe('yardstickLine', () => {
  it("names a plan's own monthly figure", () => {
    expect(yardstickLine(gapOf())).toBe("That's the extra it takes to cover the £650/month your plan needs.")
  })

  it('names the 5-year cap and the share chosen in a share-of-spare-cash plan', () => {
    expect(yardstickLine(gapOf({ yardstick: { kind: 'withinCap', ratePct: 25, capMonths: 60 } }))).toBe(
      "That's the extra it takes to reach your goal within 5 years, saving 25% of your spare cash.",
    )
  })

  it('says how much only brings outgoings back within take-home (#356)', () => {
    expect(yardstickLine(gapOf({ overCommitted: 300 }))).toBe(
      "That's the extra it takes to cover the £650/month your plan needs. It includes £300/month to bring your outgoings back within your take-home pay.",
    )
    expect(yardstickLine(gapOf({ overCommitted: 0.2 }))).toMatch(/It includes £1\/month/)
  })
})

describe('freeItUpLine', () => {
  const ACTION = 'Spend £150 less each month, or put £150 less away elsewhere.'

  it('names both the outgoings and the regular saving', () => {
    expect(freeItUpLine(gapOf())).toBe(`${ACTION} Your outgoings come to £1,200 a month, and you already put away £300.`)
  })

  it('names only what was entered', () => {
    expect(freeItUpLine(gapOf({ regularSaving: 0 }))).toBe(`${ACTION} Your outgoings come to £1,200 a month.`)
    expect(freeItUpLine(gapOf({ essentials: 0 }))).toBe(`${ACTION} You already put away £300 a month.`)
  })

  it('says there is nothing to cut when neither was entered', () => {
    expect(freeItUpLine(gapOf({ essentials: 0, regularSaving: 0 }))).toBe(
      "You haven't entered any outgoings or regular saving to cut back on, so earning it is the way to close this gap.",
    )
  })

  it('quotes a gap of pennies as £1', () => {
    expect(freeItUpLine(gapOf({ monthly: 0.01 }))).toMatch(/^Spend £1 less each month, or put £1 less away elsewhere\./)
  })
})

describe('afterDeductions', () => {
  it.each<[string, PayProfile, string]>([
    ['nothing else', NO_DEDUCTIONS, 'tax and NI'],
    ['a student loan', PLAN_2, 'tax, NI and student loan'],
    ['a Postgraduate Loan alone', { studentPlan: 'none', postgradLoan: true, pension: null }, 'tax, NI and student loan'],
    [
      'a pension',
      { studentPlan: 'none', postgradLoan: false, pension: { arrangement: 'netpay', mode: 'percent', percent: 5, monthlyAmount: 0 } },
      'tax, NI and pension',
    ],
    [
      'both',
      { studentPlan: 'plan1', postgradLoan: true, pension: { arrangement: 'sacrifice', mode: 'percent', percent: 5, monthlyAmount: 0 } },
      'tax, NI, student loan and pension',
    ],
  ])('names what comes off pay with %s', (_label, profile, words) => {
    expect(afterDeductions(profile)).toBe(words)
  })
})

describe('earnItWording', () => {
  it('words a pay rise on a typed salary with "about" and the salary as typed', () => {
    const { sentence, lowerSalaryNote } = earnIt(monthlyNet(50000), salary(45250))
    expect(sentence).toBe('About £4,750/yr more salary would take home that much more after tax and NI, on your £45,250 salary.')
    expect(lowerSalaryNote).toBeNull()
  })

  it('words a pay rise on an estimated salary with "roughly" (#358\'s £400)', () => {
    // £2,000 take-home is about £28,400; £2,020 needs about £28,800.
    const { sentence } = earnIt(2020, takeHome(2000))
    expect(sentence).toBe('Roughly £400/yr more salary would take home that much more after tax and NI, on your estimated £28,400.')
  })

  it('says a rise the rounding swallows is under £100, never £0', () => {
    expect(earnIt(monthlyNet(30000) + 0.3, salary(30000)).sentence).toBe(
      'A pay rise of under £100/yr would take home that much more after tax and NI, on your £30,000 salary.',
    )
    expect(earnIt(2000.3, takeHome(2000)).sentence).toBe(
      'A pay rise of under £100/yr would take home that much more after tax and NI, on your estimated £28,400.',
    )
  })

  it.each([
    [30040, 'under £100/yr'],
    [30060, '£100/yr'],
    [30100, '£100/yr'],
    [30149, '£100/yr'],
    [30151, '£200/yr'],
  ])('rounds a salary needed of about £%i either side of the £100 boundary as before', (needed, rise) => {
    expect(payRiseNow(earnIt(monthlyNet(needed), salary(30000)).sentence)).toBe(rise)
  })

  it('names the student loan and pension it was worked out under', () => {
    expect(earnIt(2600, takeHome(2000), undefined, PLAN_2).sentence).toMatch(/after tax, NI and student loan, on your estimated /)
  })

  it('gives the salary needed, without a rise, when more than one salary gives the take-home entered', () => {
    // STEEP_TAPER_TAX_YEAR's take-home dips, so £57,500 a year comes from three salaries.
    const { flip, sentence, lowerSalaryNote } = earnIt(5000, takeHome(57500 / 12), STEEP_TAPER_TAX_YEAR)
    expect(flip.currentGross).toBeNull()
    expect(sentence).toBe(
      `A salary of about ${fmt(roundSalary(flip.requiredGross))} a year would take home enough after tax and NI. More than one salary gives the take-home you entered, so we can't estimate yours or the pay rise. Switch to “Annual salary” on the Budget step to compare.`,
    )
    expect(lowerSalaryNote).toBeNull()
  })

  it("explains a lower salary reaching the target while the user's own falls short, in step with the rise", () => {
    // On £104,000 the user takes home £57,176.50. £57,300 is reached at about
    // £97,441, and then not again until about £108,113.
    const { flip, sentence, lowerSalaryNote } = earnIt(57300 / 12, salary(104000), STEEP_TAPER_TAX_YEAR)
    expect(flip.requiredGross).toBeLessThan(104000)
    expect(lowerSalaryNote).toBe(
      'On your payslip, a salary of about £97,400 also takes home enough, but from your £104,000 salary the next salary that does is about £108,100.',
    )
    expect(payRiseNow(sentence)).toBe('£4,100/yr')
  })

  describe('gives the pay rise the old panel gave, for the same inputs', () => {
    /** Gross gaps that fall short, from a pound a year to tens of thousands. */
    const RISES = [1, 49, 51, 99, 101, 149, 151, 2500, 20000]
    /** A few pence a month either side of an exact gap. */
    const PENNIES = [-0.3, 0, 0.3]
    const SALARIES = [12000, 12570, 18000, 24500, 30000, 37430, 45250, 50270, 62000, 87650, 99999, 100000, 112345, 125140, 150000]

    /** Every case where the new sentence's rise differs from the old row's, for pay entered as `payOf` gives it. */
    function differences(current: number, payOf: (gross: number) => CurrentPay, profile: PayProfile = NO_DEDUCTIONS): string[] {
      const pay = payOf(current)
      const found: string[] = []
      for (const rise of RISES) {
        for (const pence of PENNIES) {
          const required = monthlyNet(current + rise, undefined, profile) + pence
          const { flip, sentence } = earnIt(required, pay, undefined, profile)
          if (flip.alreadyEnough) continue
          const [before, now] = [payRiseBefore(flip, pay), payRiseNow(sentence)]
          if (before !== now) found.push(`+£${rise}${pence ? ` ${pence}/mo` : ''}: was ${before}, now ${now}`)
        }
      }
      return found
    }

    it.each(SALARIES)('for a typed salary of £%i', (current) => {
      expect(differences(current, salary)).toEqual([])
    })

    it.each(SALARIES)('for the take-home of a £%i salary', (current) => {
      expect(differences(current, (gross) => takeHome(roundPence(monthlyNet(gross))))).toEqual([])
    })

    it.each([24500, 30000, 62000])('under a Plan 2 student loan, for a typed salary of £%i and its take-home', (current) => {
      expect(differences(current, salary, PLAN_2)).toEqual([])
      expect(differences(current, (gross) => takeHome(roundPence(monthlyNet(gross, undefined, PLAN_2))), PLAN_2)).toEqual([])
    })

    it('in the £100k–£125,140 taper band, typed and estimated', () => {
      for (const pay of [salary(90000), takeHome(3000)]) {
        const { flip, sentence } = earnIt(6100, pay)
        expect(flip.inTaperBand).toBe(true)
        expect(payRiseNow(sentence)).toBe(payRiseBefore(flip, pay))
      }
    })

    it('past a student-loan payslip plateau, typed and estimated', () => {
      for (const pay of [salary(60000), takeHome(3000)]) {
        const { flip, sentence } = earnIt(58700 / 12, pay, STEEP_TAPER_TAX_YEAR, PLAN_2)
        expect(flip.payslipPlateau).not.toBeNull()
        expect(payRiseNow(sentence)).toBe(payRiseBefore(flip, pay))
      }
    })
  })
})

describe('the salary notes', () => {
  it('explain a salary needed that sits past a stretch where take-home stops rising', () => {
    const flip = salaryFlip(58700 / 12, takeHome(3000), STEEP_TAPER_TAX_YEAR)
    if (!flip.payslipPlateau) throw new Error('expected a plateau')
    expect(plateauNote(flip.payslipPlateau, flip.requiredGross)).toBe(
      'On your payslip, pay between about £100,000 and £110,700 takes home no more than £100,000 does, so the first salary past that stretch to take home enough is about £110,800.',
    )
  })

  it('quote the £ of salary per £1 of take-home in the taper band', () => {
    expect(taperNote(1.6129)).toBe(
      'This lands in the £100k “tax trap”, where the personal allowance tapers away — every extra £1 of take-home here needs about £1.61 of salary.',
    )
  })

  it('say how little is kept, instead of a ballooning figure, where an extra £1 keeps under 10p', () => {
    const flip = salaryFlip(netFromGross(110000, FIVE_PENCE_TAPER_TAX_YEAR) / 12, takeHome(2000), FIVE_PENCE_TAPER_TAX_YEAR)
    expect(flip.salaryPerTakeHome).toBeNull()
    expect(taperNote(flip.salaryPerTakeHome)).toBe(
      'This lands in the £100k “tax trap”, where the personal allowance tapers away — on your payslip you keep less than 10p of each extra £1 of salary here.',
    )
  })

  it('place the salary needed against the UK median', () => {
    const above = salaryFlip(3000, takeHome(2000))
    expect(above.vsMedian).toBe('above')
    expect(medianLine(above)).toBe(
      `That's a salary of about ${fmt(roundSalary(above.requiredGross))}, above the UK median full-time salary of ${fmt(above.medianFullTimeSalary)}.`,
    )

    const below = salaryFlip(1000, takeHome(900))
    expect(below.vsMedian).toBe('below')
    expect(medianLine(below)).toMatch(/, below the UK median full-time salary of /)

    // ~£2,540/mo take-home reverses to a gross within ±5% of the median.
    const about = salaryFlip(2540, takeHome(2000))
    expect(about.vsMedian).toBe('about')
    expect(medianLine(about)).toMatch(/, around the UK median full-time salary of /)
  })
})
