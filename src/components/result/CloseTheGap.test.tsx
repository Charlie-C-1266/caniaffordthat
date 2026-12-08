// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { CloseTheGap } from './CloseTheGap'
import type { CurrentPay } from '../../lib/reverse'
import type { SpareCashGap } from '../../lib/gap'
import type { PayProfile } from '../../lib/deductions'
import type { TaxYear } from '../../lib/taxYears'
import { netFromGross } from '../../lib/salary'
import { FIVE_PENCE_TAPER_TAX_YEAR, STEEP_TAPER_TAX_YEAR } from '../../test/taxYearFixtures'
import { newTabName } from '../../test/newTabName'

// The panel's own assembly (#443): what it leads with, which routes and
// notes it shows, and what its caption and link say. Its sentences are
// pinned word for word in lib/gapCopy.test.ts and its figures in
// lib/gap.test.ts, derive.test.ts and vehicle.test.ts.

const ACCENT = '#94a3b8'

/** A £600/month gap on a £2,000 take-home, measured against a £1,800/month plan. */
const gapOf = (overrides: Partial<SpareCashGap> = {}): SpareCashGap => ({
  monthly: 600,
  yardstick: { kind: 'plan', monthly: 1800 },
  overCommitted: 0,
  essentials: 1400,
  regularSaving: 200,
  requiredTakeHomeMonthly: 2600,
  ...overrides,
})

const takeHome = (takeHomeMonthly: number): CurrentPay => ({ kind: 'takehome', takeHomeMonthly })
const salary = (grossAnnual: number): CurrentPay => ({ kind: 'salary', grossAnnual })

function renderPanel(gap: SpareCashGap, current: CurrentPay = takeHome(2000), extra: { year?: TaxYear; profile?: PayProfile } = {}) {
  render(<CloseTheGap gap={gap} current={current} accentColor={ACCENT} {...extra} />)
}

const text = (testId: string) => screen.getByTestId(testId).textContent

describe('CloseTheGap', () => {
  afterEach(cleanup)

  it('is a region named "Close the gap"', () => {
    renderPanel(gapOf())
    expect(screen.getByRole('region', { name: 'Close the gap' })).toBeTruthy()
  })

  it('leads with the gap a month, in the accent it is given', () => {
    renderPanel(gapOf())
    expect(text('close-the-gap-headline')).toBe('£600/month more spare cash would do it.')
    const figure = screen.getByText('£600/month')
    expect(figure.style.color).toBe('rgb(148, 163, 184)')
  })

  it('reads at least £1/month for a gap of a penny', () => {
    renderPanel(gapOf({ monthly: 0.01, requiredTakeHomeMonthly: 2000.01 }))
    expect(text('close-the-gap-headline')).toBe('£1/month more spare cash would do it.')
    expect(document.body.textContent).not.toMatch(/£0(?![.,\d])/)
  })

  it('says what the gap is measured against', () => {
    renderPanel(gapOf({ yardstick: { kind: 'withinCap', ratePct: 50, capMonths: 60 } }))
    expect(screen.getByText("That's the extra it takes to reach your goal within 5 years, saving 50% of your spare cash.")).toBeTruthy()
  })

  it('gives both routes, freeing it up first', () => {
    renderPanel(gapOf())
    const [free, earn] = [screen.getByTestId('close-the-gap-free'), screen.getByTestId('close-the-gap-earn')]
    expect(free.compareDocumentPosition(earn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(free.textContent).toBe(
      'Free it upSpend £600 less each month, or put £600 less away elsewhere. Your outgoings come to £1,400 a month, and you already put away £200.',
    )
    expect(earn.textContent).toMatch(
      /^Or earn itRoughly £[\d,]+\/yr more salary would take home that much more after tax and NI, on your estimated £28,400\.$/,
    )
  })

  it('words the pay rise against a typed salary', () => {
    renderPanel(gapOf(), salary(30000))
    expect(text('close-the-gap-earn')).toMatch(/^Or earn itAbout £[\d,]+\/yr more salary .* on your £30,000 salary\.$/)
  })

  it('places the salary needed against the UK median', () => {
    renderPanel(gapOf())
    expect(
      screen.getByText(/^That's a salary of about £[\d,]+, (above|below|around) the UK median full-time salary of £[\d,]+\.$/),
    ).toBeTruthy()
  })

  it('shows no payslip or taper note for an ordinary salary', () => {
    renderPanel(gapOf())
    expect(screen.queryByText(/^On your payslip/)).toBeNull()
    expect(screen.queryByText(/tax trap/)).toBeNull()
  })

  it('shows the taper note when the salary needed lands in the £100k band', () => {
    renderPanel(gapOf({ requiredTakeHomeMonthly: 6100, monthly: 3100 }), takeHome(3000))
    expect(
      screen.getByText(/^This lands in the £100k “tax trap”.* every extra £1 of take-home here needs about £\d\.\d\d of salary\.$/),
    ).toBeTruthy()

    cleanup()
    const required = netFromGross(110000, FIVE_PENCE_TAPER_TAX_YEAR) / 12
    renderPanel(gapOf({ requiredTakeHomeMonthly: required }), takeHome(2000), { year: FIVE_PENCE_TAPER_TAX_YEAR })
    expect(screen.getByText(/keep less than 10p of each extra £1 of salary here\.$/)).toBeTruthy()
  })

  it('shows the plateau note past a stretch where take-home stops rising', () => {
    renderPanel(gapOf({ requiredTakeHomeMonthly: 58700 / 12 }), takeHome(3000), { year: STEEP_TAPER_TAX_YEAR })
    expect(screen.getByText(/^On your payslip, pay between about £100,000 and £110,700 takes home no more/)).toBeTruthy()
  })

  it("shows the lower-salary note where a salary below the user's own takes home enough", () => {
    renderPanel(gapOf({ requiredTakeHomeMonthly: 57300 / 12 }), salary(104000), { year: STEEP_TAPER_TAX_YEAR })
    expect(screen.getByText(/^On your payslip, a salary of about £97,400 also takes home enough/)).toBeTruthy()
  })

  it('gives the salary needed, without a rise, when no single salary gives the take-home entered', () => {
    renderPanel(gapOf({ requiredTakeHomeMonthly: 5000 }), takeHome(57500 / 12), { year: STEEP_TAPER_TAX_YEAR })
    expect(text('close-the-gap-earn')).toMatch(/More than one salary gives the take-home you entered/)
  })

  it('names the tax year and the pay profile it worked the pay rise out under', () => {
    renderPanel(gapOf(), takeHome(2000), { profile: { studentPlan: 'plan2', postgradLoan: false, pension: null } })
    expect(
      screen.getByText(/^Estimate for England, Wales & NI, 20\d\d\/\d\d — single PAYE salary, Plan 2 student loan, no pension\.$/),
    ).toBeTruthy()
    expect(text('close-the-gap-earn')).toMatch(/after tax, NI and student loan/)

    cleanup()
    renderPanel(gapOf(), takeHome(57500 / 12), { year: STEEP_TAPER_TAX_YEAR })
    expect(screen.getByText(/steep taper \(test only\)/)).toBeTruthy()
  })

  it('links to the salary methodology through TextLink, saying it opens a new tab (#379)', () => {
    renderPanel(gapOf())
    const link = screen.getByRole('link', { name: newTabName('See how the pay rise is worked out →') })
    expect(link.getAttribute('href')).toBe('/methodology/salary/')
    expect(link.getAttribute('target')).toBe('_blank')
  })

  it('no longer says "you already earn enough" or quotes a margin to spare', () => {
    renderPanel(gapOf())
    expect(document.body.textContent).not.toMatch(/already earn|to spare|YOU CAN COVER IT|PAY RISE NEEDED|Flip it/i)
  })
})
