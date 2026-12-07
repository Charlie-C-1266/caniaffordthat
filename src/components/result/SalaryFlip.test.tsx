// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { SalaryFlip } from './SalaryFlip'
import { salaryFlip, type CurrentPay } from '../../lib/reverse'
import { fmt, roundPence } from '../../lib/calculations'
import type { TaxYear } from '../../lib/taxYears'
import { netFromGross } from '../../lib/salary'
import { FIVE_PENCE_TAPER_TAX_YEAR, STEEP_TAPER_TAX_YEAR } from '../../test/taxYearFixtures'
import type { PayProfile } from '../../lib/deductions'
import { newTabName } from '../../test/newTabName'

// The engine (lib/reverse.ts) is already well tested; these tests cover the
// *display* branching this component owns: which subheadline renders, which
// median-comparison phrasing, whether the taper-band note appears, and how a
// typed, estimated or unknowable current salary is shown. Each case derives
// its expected engine output by calling salaryFlip with the same inputs the
// component will, and first sanity-checks that the inputs really land in the
// intended branch — so a future tax-table change that moves a scenario out of
// its branch fails loudly here instead of silently testing the wrong copy.

const ACCENT = '#4ade80'

/** Mirrors the component's nearest-£100 display rounding. */
const roundSalary = (n: number) => Math.round(n / 100) * 100

/** Current pay as take-home mode reports it. */
const takeHome = (takeHomeMonthly: number): CurrentPay => ({ kind: 'takehome', takeHomeMonthly })

/** Current pay as salary mode reports it. */
const salary = (grossAnnual: number): CurrentPay => ({ kind: 'salary', grossAnnual })

/** A figure the scenario is meant to know; fails the test, rather than formatting `null`, when it doesn't. */
function known(value: number | null): number {
  if (value === null) throw new Error('Expected this scenario to have a single current salary')
  return value
}

/** The note shown when no single salary explains the take-home entered. */
const NO_SINGLE_SALARY = /More than one salary gives the take-home you entered/

function renderFlip(requiredTakeHomeMonthly: number, current: CurrentPay | number, year?: TaxYear) {
  const pay = typeof current === 'number' ? takeHome(current) : current
  render(<SalaryFlip requiredTakeHomeMonthly={requiredTakeHomeMonthly} current={pay} accentColor={ACCENT} year={year} />)
  return salaryFlip(requiredTakeHomeMonthly, pay, year)
}

describe('SalaryFlip display branches', () => {
  afterEach(cleanup)

  it('renders the "already earn enough" subheadline and total row when current pay covers the plan', () => {
    const flip = renderFlip(1000, 3000)
    expect(flip.alreadyEnough).toBe(true)

    expect(screen.getByText(/^You already earn enough/)).toBeTruthy()
    expect(
      screen.getByText(
        `You already earn enough — this needs about ${fmt(roundSalary(flip.requiredGross))} a year, and you're on roughly ${fmt(roundSalary(known(flip.currentGross)))}.`,
      ),
    ).toBeTruthy()
    expect(screen.getByText('YOU CAN COVER IT')).toBeTruthy()
    // The margin is the difference between the two salaries as shown (#358).
    expect(screen.getByText(`${fmt(roundSalary(known(flip.currentGross)) - roundSalary(flip.requiredGross))} to spare`)).toBeTruthy()
  })

  it('renders the pay-rise subheadline with the rounded gap and monthly-gap figures when pay falls short', () => {
    const flip = renderFlip(3000, 2000)
    expect(flip.alreadyEnough).toBe(false)

    // The rise is the difference between the two salaries as shown (#358).
    const gap = roundSalary(flip.requiredGross) - roundSalary(known(flip.currentGross))
    expect(
      screen.getByText(
        `That's roughly a ${fmt(gap)} pay rise on your estimated ${fmt(roundSalary(known(flip.currentGross)))} — about ${fmt(
          Math.round(flip.takeHomeMonthlyGap),
        )}/month more take-home.`,
      ),
    ).toBeTruthy()
    expect(screen.getByText('YOUR SALARY (EST.)')).toBeTruthy()
    expect(screen.getByText('PAY RISE NEEDED')).toBeTruthy()
    expect(screen.getByText(`${fmt(gap)}/yr`)).toBeTruthy()
    expect(screen.queryByText(NO_SINGLE_SALARY)).toBeNull()
  })

  it('phrases the median comparison as "Around the UK median" when the required gross sits near it', () => {
    // ~£2,540/mo take-home reverses to a gross within ±5% of the median.
    const flip = renderFlip(2540, 2000)
    expect(flip.vsMedian).toBe('about')

    expect(screen.getByText(`Around the UK median full-time salary of ${fmt(flip.medianFullTimeSalary)}.`)).toBeTruthy()
  })

  it('phrases the median comparison as above/below outside that band', () => {
    const flip = renderFlip(3000, 2000)
    expect(flip.vsMedian).toBe('above')

    expect(screen.getByText(`That's above the UK median full-time salary of ${fmt(flip.medianFullTimeSalary)}.`)).toBeTruthy()

    cleanup()

    const low = renderFlip(1000, 900)
    expect(low.vsMedian).toBe('below')
    expect(screen.getByText(`That's below the UK median full-time salary of ${fmt(low.medianFullTimeSalary)}.`)).toBeTruthy()
  })

  it('shows the £100k taper-band note only when the required gross lands in the taper', () => {
    // ~£6,100/mo take-home reverses to a gross inside the £100k–£125,140 taper.
    const flip = renderFlip(6100, 3000)
    expect(flip.inTaperBand).toBe(true)

    expect(screen.getByText(/tax trap/)).toBeTruthy()
    expect(screen.getByText(new RegExp(`£\\s*${known(flip.salaryPerTakeHome).toFixed(2)} of salary`))).toBeTruthy()
  })

  it('omits the taper-band note for an ordinary salary', () => {
    const flip = renderFlip(3000, 2000)
    expect(flip.inTaperBand).toBe(false)

    expect(screen.queryByText(/tax trap/)).toBeNull()
  })

  it('links to the salary methodology through TextLink, saying it opens a new tab (#379)', () => {
    renderFlip(3000, 2000)
    const link = screen.getByRole('link', { name: newTabName('See how this is worked out →') })
    expect(link.getAttribute('href')).toBe('/methodology/salary/')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('renders the required gross figure rounded to the nearest £100, as headline and breakdown row', () => {
    const flip = renderFlip(3000, 2000)
    expect(screen.getAllByText(`${fmt(roundSalary(flip.requiredGross))}/yr`)).toHaveLength(2)
  })
})

describe('SalaryFlip with a salary the user typed', () => {
  afterEach(cleanup)

  it('shows the typed salary exactly, not as an estimate', () => {
    // £45,250 would round to £45,300 as an estimate; typed, it stays as typed.
    const flip = renderFlip(1000, salary(45250))
    expect(flip.alreadyEnough).toBe(true)

    expect(screen.getByText('YOUR SALARY')).toBeTruthy()
    expect(screen.queryByText('YOUR SALARY (EST.)')).toBeNull()
    expect(screen.getByText('£45,250/yr')).toBeTruthy()
    expect(
      screen.getByText(`You already earn enough — this needs about ${fmt(roundSalary(flip.requiredGross))} a year, and you're on £45,250.`),
    ).toBeTruthy()
  })

  it('words the pay rise against the typed salary', () => {
    const flip = renderFlip(3000, salary(40000))
    expect(flip.alreadyEnough).toBe(false)

    const gap = roundSalary(flip.requiredGross) - 40000
    expect(
      screen.getByText(
        `That's roughly a ${fmt(gap)} pay rise on your £40,000 salary — about ${fmt(Math.round(flip.takeHomeMonthlyGap))}/month more take-home.`,
      ),
    ).toBeTruthy()
    expect(screen.getByText('PAY RISE NEEDED')).toBeTruthy()
  })
})

// STEEP_TAPER_TAX_YEAR's take-home dips between £100,000 and £106,285, so
// £57,500 a year comes from three salaries. No real table does this yet.
describe('SalaryFlip when more than one salary gives the take-home entered', () => {
  afterEach(cleanup)

  const ambiguousTakeHome = 57500 / 12

  it('leaves out the salary estimate and gives the shortfall in take-home', () => {
    const flip = renderFlip(5000, ambiguousTakeHome, STEEP_TAPER_TAX_YEAR)
    expect(flip.currentGross).toBeNull()
    expect(flip.alreadyEnough).toBe(false)

    const shortfall = fmt(Math.round(flip.takeHomeMonthlyGap))
    expect(
      screen.getByText(
        `This needs about ${fmt(roundSalary(flip.requiredGross))} a year — about ${shortfall}/month more take-home than you have now.`,
      ),
    ).toBeTruthy()
    expect(screen.queryByText('YOUR SALARY (EST.)')).toBeNull()
    expect(screen.queryByText('YOUR SALARY')).toBeNull()
    expect(screen.queryByText('PAY RISE NEEDED')).toBeNull()
    expect(screen.getByText('MORE TAKE-HOME NEEDED')).toBeTruthy()
    expect(screen.getByText(`${shortfall}/mo`)).toBeTruthy()
    expect(screen.getByText(NO_SINGLE_SALARY)).toBeTruthy()
  })

  it('still says the plan is covered, in take-home', () => {
    const flip = renderFlip(4000, ambiguousTakeHome, STEEP_TAPER_TAX_YEAR)
    expect(flip.currentGross).toBeNull()
    expect(flip.alreadyEnough).toBe(true)

    expect(screen.getByText(`You already take home enough — this needs about ${fmt(roundSalary(flip.requiredGross))} a year.`)).toBeTruthy()
    expect(screen.getByText('YOU CAN COVER IT')).toBeTruthy()
    expect(screen.getByText(`${fmt(Math.round(-flip.takeHomeMonthlyGap))}/mo to spare`)).toBeTruthy()
    expect(screen.getByText(NO_SINGLE_SALARY)).toBeTruthy()
  })

  it('names the tax year it was worked out for', () => {
    renderFlip(5000, ambiguousTakeHome, STEEP_TAPER_TAX_YEAR)
    expect(screen.getByText(/steep taper \(test only\)/)).toBeTruthy()
  })
})

// Every note here says "on your payslip": the figures are right for this
// month's budget, and none of them may suggest anyone ends the year worse off
// for earning more.
describe('SalaryFlip on the payslip where take-home stops rising', () => {
  afterEach(cleanup)

  /** Any of the payslip notes. */
  const PAYSLIP_NOTE = /^On your payslip/

  it('shows no payslip note under the current table', () => {
    renderFlip(3000, 2000)
    expect(screen.queryByText(PAYSLIP_NOTE)).toBeNull()

    cleanup()

    renderFlip(3000, salary(40000))
    expect(screen.queryByText(PAYSLIP_NOTE)).toBeNull()
  })

  it('explains a salary needed that sits past a stretch where take-home stops rising', () => {
    // £58,700 a year is just above what £100,000 takes home on this table, and
    // take-home only climbs back to that level at about £110,673.
    const flip = renderFlip(58700 / 12, 3000, STEEP_TAPER_TAX_YEAR)
    expect(flip.payslipPlateau).not.toBeNull()

    expect(
      screen.getByText(
        'On your payslip, pay between about £100,000 and £110,700 takes home no more than £100,000 does, so the first salary past that stretch to take home enough is about £110,800.',
      ),
    ).toBeTruthy()
  })

  it("explains a lower salary reaching the target while the user's own falls short", () => {
    // On £104,000 the user takes home £57,176.50. £57,300 is reached at about
    // £97,441, and then not again until about £108,113.
    const flip = renderFlip(57300 / 12, salary(104000), STEEP_TAPER_TAX_YEAR)
    expect(flip.alreadyEnough).toBe(false)
    expect(flip.requiredGross).toBeLessThan(104000)

    expect(
      screen.getByText(
        'On your payslip, a salary of about £97,400 also takes home enough, but from your £104,000 salary the next salary that does is about £108,100.',
      ),
    ).toBeTruthy()
    expect(screen.getByText('PAY RISE NEEDED')).toBeTruthy()
  })

  it("says nothing about a lower salary when the user's own already covers the plan", () => {
    const flip = renderFlip(57100 / 12, salary(104000), STEEP_TAPER_TAX_YEAR)
    expect(flip.alreadyEnough).toBe(true)
    expect(flip.requiredGross).toBeLessThan(104000)

    expect(screen.queryByText(PAYSLIP_NOTE)).toBeNull()
  })

  it('says how little is kept, instead of a ballooning figure, where an extra £1 keeps under 10p', () => {
    const year = FIVE_PENCE_TAPER_TAX_YEAR
    const flip = renderFlip(netFromGross(110000, year) / 12, 2000, year)
    expect(flip.inTaperBand).toBe(true)
    expect(flip.salaryPerTakeHome).toBeNull()

    expect(
      screen.getByText(
        'This lands in the £100k “tax trap”, where the personal allowance tapers away — on your payslip you keep less than 10p of each extra £1 of salary here.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText(/of salary\.$/)).toBeNull()
  })
})

/** A profile whose only deduction is a pension of `monthlyAmount` a month, paid from net pay. */
const amountPension = (monthlyAmount: number): PayProfile => ({
  studentPlan: 'none',
  postgradLoan: false,
  pension: { arrangement: 'netpay', mode: 'amount', percent: 0, monthlyAmount },
})

describe('SalaryFlip under a pay profile', () => {
  afterEach(cleanup)

  const PLAN_2_NET_PAY: PayProfile = {
    studentPlan: 'plan2',
    postgradLoan: false,
    pension: { arrangement: 'netpay', mode: 'percent', percent: 5, monthlyAmount: 0 },
  }

  it('works the salary needed out under the loan and pension', () => {
    // £2,500 a month: about £36,800 with neither, about £40,400 with Plan 2
    // and a 5% net pay pension.
    render(<SalaryFlip requiredTakeHomeMonthly={2500} current={takeHome(2000)} accentColor={ACCENT} profile={PLAN_2_NET_PAY} />)
    expect(screen.getAllByText('£40,400/yr')).toHaveLength(2)
  })

  it('names what it applied in its caption', () => {
    render(<SalaryFlip requiredTakeHomeMonthly={2500} current={takeHome(2000)} accentColor={ACCENT} profile={PLAN_2_NET_PAY} />)
    expect(screen.getByText(/single PAYE salary, Plan 2 student loan, 5% net pay pension\./)).toBeTruthy()
    cleanup()
    render(<SalaryFlip requiredTakeHomeMonthly={2500} current={takeHome(2000)} accentColor={ACCENT} />)
    expect(screen.getByText(/single PAYE salary, no student loan or pension\./)).toBeTruthy()
  })

  it('shows a £-a-month pension to the penny in its caption (#318)', () => {
    // The flip panel shares describePayProfile with the Budget step's
    // payslip, so the rounding fixed there must not come back here: £150.50
    // read "£151/month", and 40p read "£0/month".
    render(<SalaryFlip requiredTakeHomeMonthly={2500} current={takeHome(2000)} accentColor={ACCENT} profile={amountPension(150.5)} />)
    expect(screen.getByText(/single PAYE salary, no student loan, £150\.50\/month net pay pension\./)).toBeTruthy()

    cleanup()
    render(<SalaryFlip requiredTakeHomeMonthly={2500} current={takeHome(2000)} accentColor={ACCENT} profile={amountPension(0.4)} />)
    expect(screen.getByText(/no student loan, £0\.40\/month net pay pension\./)).toBeTruthy()

    // And a whole-pound amount keeps the wording it already had.
    cleanup()
    render(<SalaryFlip requiredTakeHomeMonthly={2500} current={takeHome(2000)} accentColor={ACCENT} profile={amountPension(150)} />)
    expect(screen.getByText(/no student loan, £150\/month net pay pension\./)).toBeTruthy()
  })
})

/** The value beside a breakdown row's label, as displayed. */
function rowValue(label: string): string {
  return screen.getByText(label, { exact: true }).nextElementSibling?.textContent ?? ''
}

/** A displayed `£12,345` figure (with any suffix) as a number. */
function pounds(text: string): number {
  const match = /£([\d,]+)/.exec(text)
  if (!match) throw new Error(`No £ figure in "${text}"`)
  return Number(match[1].replaceAll(',', ''))
}

/** The panel's text, for checks that no figure in it reads £0. */
const panelText = () => document.body.textContent ?? ''

/** Every way a gap that rounded to nothing used to be quoted (#358). */
const ZERO_GAP = /£0 pay rise|£0\/yr|£0\/month more|£0\/mo|£0 to spare/

/** What the total row says, beside what the two salary rows above it imply it should say. */
interface TotalReading {
  /** The total row's figure, or `'worded'` for a gap the rounding swallowed. */
  shown: number | 'worded'
  /** The salary rows' difference the right way round, or `'worded'` when it isn't above zero. */
  fromRows: number | 'worded'
  /** Whether any figure in the panel reads as a £0 gap. */
  zeroGap: boolean
}

/**
 * Reads the total row against the two salary rows as displayed: a pay rise is
 * the salary needed minus the user's, a margin to spare the reverse, and the
 * worded values stand for a gap that isn't above zero once rounded.
 */
function readTotal(salaryLabel: 'YOUR SALARY' | 'YOUR SALARY (EST.)'): TotalReading {
  const needed = pounds(rowValue('SALARY NEEDED'))
  const yours = pounds(rowValue(salaryLabel))
  const covered = screen.queryByText('YOU CAN COVER IT') !== null
  const total = rowValue(covered ? 'YOU CAN COVER IT' : 'PAY RISE NEEDED')
  const difference = covered ? yours - needed : needed - yours
  return {
    shown: total === 'only just' || total === 'under £100/yr' ? 'worded' : pounds(total),
    fromRows: difference > 0 ? difference : 'worded',
    zeroGap: ZERO_GAP.test(panelText()),
  }
}

/** Asserts the total row agrees with the salary rows, and nothing reads £0. */
function expectRowsAddUp(salaryLabel: 'YOUR SALARY' | 'YOUR SALARY (EST.)') {
  const { shown, fromRows, zeroGap } = readTotal(salaryLabel)
  expect(shown).toBe(fromRows)
  expect(zeroGap).toBe(false)
}

/**
 * Renders a flip for every gap and a few pence either side, and returns each
 * case whose total row disagrees with its salary rows or reads £0.
 */
function disagreements(current: number, pay: CurrentPay, salaryLabel: 'YOUR SALARY' | 'YOUR SALARY (EST.)'): string[] {
  const found: string[] = []
  for (const gap of gapsFrom(current)) {
    for (const pence of PENNIES) {
      renderFlip(monthlyNet(current + gap) + pence, pay)
      const { shown, fromRows, zeroGap } = readTotal(salaryLabel)
      if (shown !== fromRows || zeroGap)
        found.push(`gap ${gap}${pence ? ` ${pence > 0 ? '+' : '−'}30p/mo` : ''}: shows ${shown}, rows ${fromRows}`)
      cleanup()
    }
  }
  return found
}

/** A few pence a month either side of an exact gap. */
const PENNIES = [-0.3, 0, 0.3]

/** The gaps from `GROSS_GAPS` that leave a salary needed of at least £5,000. */
const gapsFrom = (current: number) => GROSS_GAPS.filter((gap) => current + gap >= 5000)

/** Gross gaps, either side, from a few pounds a year to tens of thousands. */
const GROSS_GAPS = [-20000, -2500, -149, -101, -60, -49, -1, 0, 1, 49, 51, 99, 101, 149, 151, 2500, 20000]

/** A month's take-home on `gross` a year, under the current table. */
const monthlyNet = (gross: number) => netFromGross(gross) / 12

describe('SalaryFlip rows that add up, and gaps that never read £0 (#358)', () => {
  afterEach(cleanup)

  it("quotes the pay rise the rows show, not the raw gap rounded on its own (#358's £300)", () => {
    // £2,000 take-home is about £28,400; £2,020 needs about £28,800. The raw
    // gap rounded on its own came to £300.
    const flip = renderFlip(2020, 2000)
    expect(roundSalary(Math.abs(known(flip.grossGap)))).toBe(300)

    expect(rowValue('SALARY NEEDED')).toBe('£28,800/yr')
    expect(rowValue('YOUR SALARY (EST.)')).toBe('£28,400/yr')
    expect(rowValue('PAY RISE NEEDED')).toBe('£400/yr')
    expect(screen.getByText(/^That's roughly a £400 pay rise on your estimated £28,400/)).toBeTruthy()
  })

  it('says a pay rise of a few pence a month is within £100, never £0', () => {
    const flip = renderFlip(monthlyNet(30000) + 0.3, salary(30000))
    expect(flip.alreadyEnough).toBe(false)

    expect(
      screen.getByText("That's within £100 of your £30,000 salary — a very small pay rise would cover it, about £1/month more take-home."),
    ).toBeTruthy()
    expect(rowValue('SALARY NEEDED')).toBe('£30,000/yr')
    expect(rowValue('PAY RISE NEEDED')).toBe('under £100/yr')
    expectRowsAddUp('YOUR SALARY')
  })

  it('says a margin of a few pence a month covers it only just, never £0 to spare', () => {
    const flip = renderFlip(monthlyNet(30000) - 0.3, salary(30000))
    expect(flip.alreadyEnough).toBe(true)

    expect(screen.getByText("You already earn just enough — this needs about £30,000 a year, and you're on £30,000.")).toBeTruthy()
    expect(rowValue('YOU CAN COVER IT')).toBe('only just')
    expectRowsAddUp('YOUR SALARY')
  })

  it('words a few pence over an estimated salary the same way', () => {
    const flip = renderFlip(2000.3, 2000)
    expect(flip.alreadyEnough).toBe(false)

    expect(
      screen.getByText(/^That's within £100 of your estimated £28,400 — a very small pay rise would cover it, about £1\/month/),
    ).toBeTruthy()
    expect(rowValue('PAY RISE NEEDED')).toBe('under £100/yr')
    expectRowsAddUp('YOUR SALARY (EST.)')
  })

  it('treats an exact match as covered only just', () => {
    renderFlip(2000, 2000)
    expect(rowValue('YOU CAN COVER IT')).toBe('only just')
    expectRowsAddUp('YOUR SALARY (EST.)')

    cleanup()
    // The take-home a typed salary is stored as, to the penny, which is what
    // the verdict runs on and so what the flip compares against (#418).
    const flip = renderFlip(roundPence(monthlyNet(30000)), salary(30000))
    expect(flip.alreadyEnough).toBe(true)
    expect(flip.takeHomeMonthlyGap).toBe(0)
    expect(rowValue('YOU CAN COVER IT')).toBe('only just')
    expectRowsAddUp('YOUR SALARY')
  })

  it.each([
    // A typed salary is shown to the pound, so the pay rise is too: the salary
    // needed rounds to £100 either side of £30,050.
    [30040, '£30,000/yr', 'under £100/yr'],
    [30060, '£30,100/yr', '£100/yr'],
    [30100, '£30,100/yr', '£100/yr'],
    [30149, '£30,100/yr', '£100/yr'],
    [30151, '£30,200/yr', '£200/yr'],
  ])('rounds a salary needed of about £%i either side of the £100 boundary consistently', (needed, salaryRow, riseRow) => {
    renderFlip(monthlyNet(needed), salary(30000))
    expect(rowValue('SALARY NEEDED')).toBe(salaryRow)
    expect(rowValue('PAY RISE NEEDED')).toBe(riseRow)
    expectRowsAddUp('YOUR SALARY')
  })

  it('quotes a typed salary to the pound in the pay rise, so the rows still subtract', () => {
    // £45,250 typed; the salary needed shows as £50,000, a £4,750 rise.
    renderFlip(monthlyNet(50000), salary(45250))
    expect(rowValue('PAY RISE NEEDED')).toBe('£4,750/yr')
    expect(screen.getByText(/^That's roughly a £4,750 pay rise on your £45,250 salary/)).toBeTruthy()
    expectRowsAddUp('YOUR SALARY')
  })

  it('reads at least £1 for a take-home shortfall of pennies with no single current salary', () => {
    const ambiguous = 57500 / 12
    const flip = renderFlip(ambiguous + 0.3, ambiguous, STEEP_TAPER_TAX_YEAR)
    expect(flip.currentGross).toBeNull()

    expect(screen.getByText(/about £1\/month more take-home than you have now\.$/)).toBeTruthy()
    expect(rowValue('MORE TAKE-HOME NEEDED')).toBe('£1/mo')
    expect(panelText()).not.toMatch(ZERO_GAP)

    cleanup()
    renderFlip(ambiguous - 0.3, ambiguous, STEEP_TAPER_TAX_YEAR)
    expect(screen.getByText(/^You already take home just enough — this needs about/)).toBeTruthy()
    expect(rowValue('YOU CAN COVER IT')).toBe('only just')
    expect(panelText()).not.toMatch(ZERO_GAP)
  })

  it('keeps the lower-salary note in step with the pay rise it explains', () => {
    // The note's "next salary that does", less the user's own, is the rise.
    renderFlip(57300 / 12, salary(104000), STEEP_TAPER_TAX_YEAR)
    expect(screen.getByText(/the next salary that does is about £108,100\.$/)).toBeTruthy()
    expect(rowValue('PAY RISE NEEDED')).toBe('£4,100/yr')
  })

  it('keeps the plateau note in step with the rows', () => {
    renderFlip(58700 / 12, 3000, STEEP_TAPER_TAX_YEAR)
    expect(screen.getByText(/the first salary past that stretch to take home enough is about £110,800\.$/)).toBeTruthy()
    expect(rowValue('SALARY NEEDED')).toBe('£110,800/yr')
    expectRowsAddUp('YOUR SALARY (EST.)')
  })

  // A spread of salaries, with gaps from a few pence a month to tens of
  // thousands a year either side, in both ways of entering pay. A plan always
  // needs some take-home, so the salary needed stays well above nothing.
  const SALARIES = [12000, 12570, 18000, 24500, 30000, 37430, 45250, 50270, 62000, 87650, 99999, 100000, 112345, 125140, 150000]

  it.each(SALARIES)('adds up for a typed salary of £%i, whatever the gap', (current) => {
    expect(disagreements(current, salary(current), 'YOUR SALARY')).toEqual([])
  })

  it.each(SALARIES)('adds up for the take-home of a £%i salary, whatever the gap', (current) => {
    expect(disagreements(current, takeHome(monthlyNet(current)), 'YOUR SALARY (EST.)')).toEqual([])
  })
})
