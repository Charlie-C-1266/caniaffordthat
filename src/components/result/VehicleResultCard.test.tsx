// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { screen, cleanup } from '@testing-library/react'
import { renderWithCalculator } from '../../test/renderWithCalculator'
import { VehicleResultCard } from './VehicleResultCard'
import { budgetBreakdown } from '../../lib/budgetSplit'
import { DEFAULT_STATE } from '../../state/defaults'
import type { VehicleResult } from '../../lib/vehicle'
import type { SpareCashGap } from '../../lib/gap'
import type { CalculatorState } from '../../state/types'

// vehicle.ts's maths is well covered; what isn't is this card's own assembly —
// the cash-vs-finance split in "The deal", the balloon row and its two
// labels, and whether the caveats block exists at all. Each case hands the
// card a hand-built VehicleResult so a row can be pinned to one field.

const noop = () => {}

/** A financed (PCP) purchase with an estimated balloon — the flow's default shape. */
function financedResult(overrides: Partial<VehicleResult> = {}): VehicleResult {
  return {
    method: 'pcp',
    price: 18000,
    deposit: 3000,
    principal: 15000,
    financeMonthly: 260,
    balloon: 7200,
    balloonIsEstimate: true,
    termMonths: 48,
    aprPct: 9.9,
    running: { fuel: 95, maintenance: 60, insurance: 50, tax: 20, supplementMonthly: 0, total: 225 },
    totalMonthly: 485,
    spareCash: 900,
    regularSaving: 0,
    upfront: 3000,
    totalPayable: 22680,
    interestPaid: 4680,
    supplementApplies: false,
    isAffordable: true,
    verdictText: 'Yes — this car fits',
    verdictSub: 'It leaves room in your spare cash.',
    resultEyebrow: 'PCP OVER 48 MONTHS',
    headline: '£485 a month, all in',
    subheadline: 'Finance plus running costs.',
    // Kept null so these tests exercise the card, not the chart; ResultChart's
    // own branches are covered in ResultChart.test.tsx.
    projection: null,
    budget: budgetBreakdown(DEFAULT_STATE, 485),
    requiredTakeHomeMonthly: 2400,
    gap: null,
    notes: [],
    ...overrides,
  }
}

/** A cash purchase: no agreement, so no finance payment, term, APR or balloon. */
function cashResult(overrides: Partial<VehicleResult> = {}): VehicleResult {
  return financedResult({
    method: 'cash',
    deposit: 2000,
    principal: 16000,
    financeMonthly: 0,
    balloon: null,
    balloonIsEstimate: false,
    totalMonthly: 225,
    upfront: 16000,
    totalPayable: 18000,
    interestPaid: 0,
    resultEyebrow: 'PAID IN CASH',
    ...overrides,
  })
}

/** Nothing borrowed: `deriveVehicleResult` leaves the payment at £0, drops the balloon and the chart, and keeps `upfront` as the deposit. */
const coveredDeal = (overrides: Partial<VehicleResult> = {}) =>
  financedResult({
    price: 10000,
    deposit: 10000,
    principal: 0,
    financeMonthly: 0,
    balloon: null,
    balloonIsEstimate: false,
    totalMonthly: 225,
    upfront: 10000,
    totalPayable: 10000,
    interestPaid: 0,
    ...overrides,
  })

/** Renders the card under a provider seeded with the fields it reads off state. */
function renderCard(result: VehicleResult, state: Partial<CalculatorState> = {}) {
  renderWithCalculator(<VehicleResultCard result={result} scrollToIndex={noop} />, { goalId: 'car', ...state })
}

/** The £ value rendered next to a breakdown label, or null when the row is absent. */
function rowValue(label: string): string | null {
  const labelEl = screen.queryByText(label)
  return labelEl?.nextElementSibling?.textContent ?? null
}

describe('VehicleResultCard', () => {
  afterEach(() => {
    cleanup()
  })

  describe('the regular-saving row', () => {
    it('shows what the user already saves, so the deduction from spare cash is visible', () => {
      renderCard(financedResult({ regularSaving: 200 }))
      expect(rowValue('REGULAR SAVING')).toBe('£200')
    })

    it('is left out when the user saves nothing, rather than showing a £0 row', () => {
      renderCard(financedResult())
      expect(screen.queryByText('REGULAR SAVING')).toBeNull()
    })
  })

  describe('a cash purchase', () => {
    it('shows a single DUE UPFRONT total and none of the agreement rows', () => {
      renderCard(cashResult(), { itemName: 'Volkswagen Golf' })

      expect(rowValue('DUE UPFRONT')).toBe('£16,000')
      // Nothing is financed, so none of the agreement's rows apply.
      expect(screen.queryByText('AMOUNT FINANCED')).toBeNull()
      expect(screen.queryByText('TERM')).toBeNull()
      expect(screen.queryByText('APR')).toBeNull()
      expect(screen.queryByText('TOTAL INTEREST')).toBeNull()
      expect(screen.queryByText('TOTAL PAYABLE')).toBeNull()
    })

    it('omits the monthly finance-payment row, keeping only the running costs', () => {
      renderCard(cashResult())

      expect(screen.queryByText('FINANCE')).toBeNull()
      expect(screen.queryByText('PCP PAYMENT')).toBeNull()
      expect(rowValue('FUEL')).toBe('£95')
      expect(rowValue('TOTAL / MONTH')).toBe('£225')
    })

    it('never shows a final-payment row', () => {
      renderCard(cashResult())

      expect(screen.queryByText('FINAL PAYMENT')).toBeNull()
      expect(screen.queryByText('FINAL PAYMENT (EST.)')).toBeNull()
    })
  })

  describe('a cash purchase with pence in it (#373)', () => {
    it.each([
      ['1p', 9999.99, 0.01, '£9,999.99', '£0.01'],
      ['40p', 9999.6, 0.4, '£9,999.60', '£0.40'],
      ['49p', 9999.51, 0.49, '£9,999.51', '£0.49'],
      ['£1.50', 9998.5, 1.5, '£9,998.50', '£1.50'],
    ])('shows %s left exactly, beside the exact deposit', (_label, deposit, left, depositText, leftText) => {
      renderCard(cashResult({ price: 10000, deposit, principal: left, upfront: left }))

      expect(rowValue('CAR')).toBe('Vehicle — £10,000')
      expect(rowValue('DEPOSIT / PART-EX')).toBe(depositText)
      expect(rowValue('DUE UPFRONT')).toBe(leftText)
    })

    it('shows the pence on the price of a car under 50p', () => {
      renderCard(cashResult({ price: 0.4, deposit: 0, principal: 0.4, upfront: 0.4 }))

      expect(rowValue('CAR')).toBe('Vehicle — £0.40')
      expect(rowValue('DEPOSIT / PART-EX')).toBe('£0')
      expect(rowValue('DUE UPFRONT')).toBe('£0.40')
    })
  })

  describe('a finance deal the deposit covers (#350)', () => {
    it.each(['pcp', 'hp', 'loan'] as const)('takes the cash layout on %s, with no agreement rows', (method) => {
      renderCard(coveredDeal({ method }))

      expect(rowValue('DEPOSIT / PART-EX')).toBe('£10,000')
      expect(rowValue('DUE UPFRONT')).toBe('£0')
      for (const label of [
        'PCP PAYMENT',
        'HIRE PURCHASE PAYMENT',
        'PERSONAL LOAN PAYMENT',
        'AMOUNT FINANCED',
        'TERM',
        'APR',
        'FINAL PAYMENT',
        'FINAL PAYMENT (EST.)',
        'TOTAL INTEREST',
        'TOTAL IF YOU KEEP IT',
        'TOTAL PAYABLE',
      ]) {
        expect(screen.queryByText(label)).toBeNull()
      }
      // The running costs are still itemised.
      expect(rowValue('FUEL')).toBe('£95')
      expect(rowValue('TOTAL / MONTH')).toBe('£225')
    })

    it('keeps the agreement rows when even £1 is financed', () => {
      renderCard(coveredDeal({ method: 'hp', deposit: 9999, principal: 1, upfront: 9999 }))

      expect(rowValue('HIRE PURCHASE PAYMENT')).toBe('£0')
      expect(rowValue('AMOUNT FINANCED')).toBe('£1')
      expect(screen.queryByText('DUE UPFRONT')).toBeNull()
    })
  })

  describe('a financed purchase', () => {
    it('labels the monthly payment row after the agreement actually chosen', () => {
      renderCard(financedResult({ method: 'hp' }))

      expect(rowValue('HIRE PURCHASE PAYMENT')).toBe('£260')
      expect(screen.queryByText('PCP PAYMENT')).toBeNull()
    })

    it('shows the full agreement breakdown instead of a DUE UPFRONT total', () => {
      renderCard(financedResult())

      expect(rowValue('AMOUNT FINANCED')).toBe('£15,000')
      expect(rowValue('TERM')).toBe('48 months')
      expect(rowValue('APR')).toBe('9.9%')
      expect(rowValue('TOTAL INTEREST')).toBe('£4,680')
      expect(rowValue('TOTAL IF YOU KEEP IT')).toBe('£22,680')
      expect(screen.queryByText('DUE UPFRONT')).toBeNull()
    })

    it('marks an estimated balloon as an estimate', () => {
      renderCard(financedResult({ balloon: 7200, balloonIsEstimate: true }))

      expect(rowValue('FINAL PAYMENT (EST.)')).toBe('£7,200')
      expect(screen.queryByText('FINAL PAYMENT')).toBeNull()
    })

    it("leaves a lender's quoted balloon unqualified", () => {
      renderCard(financedResult({ balloon: 6500, balloonIsEstimate: false }))

      expect(rowValue('FINAL PAYMENT')).toBe('£6,500')
      expect(screen.queryByText('FINAL PAYMENT (EST.)')).toBeNull()
    })

    it('omits the final-payment row for an agreement without a balloon', () => {
      // HP and personal loans repay in full, so there's nothing left at the end.
      renderCard(financedResult({ method: 'loan', balloon: null, balloonIsEstimate: false }))

      expect(screen.queryByText('FINAL PAYMENT')).toBeNull()
      expect(screen.queryByText('FINAL PAYMENT (EST.)')).toBeNull()
      expect(rowValue('TOTAL PAYABLE')).toBe('£22,680')
    })
  })

  describe('the caveats block', () => {
    it('renders one line per note', () => {
      const notes = ['The final payment is our estimate, not a quote.', 'Over £40k attracts the VED supplement.']
      renderCard(financedResult({ notes }))

      const block = screen.getByTestId('vehicle-caveats')
      expect(Array.from(block.children, (line) => line.textContent)).toEqual(notes)
    })

    it('is absent entirely when there are no notes', () => {
      renderCard(financedResult({ notes: [] }))

      // The block itself, not just its lines: an empty wrapper would still
      // leave its bottom margin as a stray gap above what follows it.
      expect(screen.queryByTestId('vehicle-caveats')).toBeNull()
    })
  })

  it('names the car from the typed name, falling back to a generic label', () => {
    renderCard(financedResult(), { itemName: 'Volkswagen Golf' })
    expect(rowValue('CAR')).toBe('Volkswagen Golf — £18,000')

    cleanup()
    renderCard(financedResult(), { itemName: '' })
    expect(rowValue('CAR')).toBe('Vehicle — £18,000')
  })

  // #420: "   " is truthy, so a whitespace-only name used to beat the
  // fallback and the CAR row read "    — £18,000".
  it.each([
    [' ', 'one space'],
    ['   ', 'several spaces'],
    ['\t', 'a tab'],
  ])('falls back to the generic label for a name of only whitespace (%s)', (itemName) => {
    renderCard(financedResult(), { itemName })
    expect(rowValue('CAR')).toBe('Vehicle — £18,000')
  })

  it('shows a padded car name without its padding', () => {
    renderCard(financedResult(), { itemName: '  Volkswagen Golf  ' })
    expect(rowValue('CAR')).toBe('Volkswagen Golf — £18,000')
  })

  describe('the "Close the gap" panel (#443)', () => {
    it('is absent for a car that fits', () => {
      renderCard(financedResult())
      expect(screen.queryByTestId('close-the-gap')).toBeNull()
    })

    it("shows the car's gap, measured against its total monthly cost", () => {
      const gap: SpareCashGap = {
        monthly: 85,
        yardstick: { kind: 'plan', monthly: 485 },
        overCommitted: 0,
        essentials: 1500,
        regularSaving: 0,
        requiredTakeHomeMonthly: 1985,
      }
      renderCard(financedResult({ isAffordable: false, spareCash: 400, requiredTakeHomeMonthly: 1985, gap }), { takeHome: '1900' })

      expect(screen.getByTestId('close-the-gap-headline').textContent).toBe('£85/month more spare cash would do it.')
      expect(screen.getByText("That's the extra it takes to cover the £485/month your plan needs.")).toBeTruthy()
    })
  })

  it('passes the verdict through to the banner', () => {
    renderCard(financedResult({ isAffordable: false, verdictText: 'Too much car', verdictSub: 'It overruns your spare cash.' }))

    const banner = screen.getByTestId('verdict-banner')
    expect(banner.textContent).toContain('Too much car')
    expect(banner.textContent).toContain('It overruns your spare cash.')
  })
})
