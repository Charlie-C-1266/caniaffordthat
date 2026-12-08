// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { screen, cleanup } from '@testing-library/react'
import { renderWithCalculator } from '../../test/renderWithCalculator'
import { StandardResultCard } from './StandardResultCard'
import { budgetBreakdown } from '../../lib/budgetSplit'
import { DEFAULT_STATE } from '../../state/defaults'
import type { DerivedResult } from '../../lib/derive'
import type { SpareCashGap } from '../../lib/gap'
import type { CalculatorState } from '../../state/types'

// The engines behind this card (derive.ts, projection.ts, budgetSplit.ts) are
// already well tested; what has no coverage is the card's own *assembly* — the
// conditionals that decide whether a whole breakdown row exists at all. Each
// case hands the card a hand-built DerivedResult rather than going through
// derive(), so a row can be pinned to exactly one field of the result.

const noop = () => {}

/** A plain savings result: no finance totals, no gap to close. */
function savingsResult(overrides: Partial<DerivedResult> = {}): DerivedResult {
  return {
    spareCash: 1200,
    regularSaving: 0,
    grossTarget: 10000,
    target: 8000,
    months: 20,
    contribution: 400,
    // Finance-only figures; `undefined` is what a savings plan leaves behind.
    totalCost: undefined,
    interestPaid: undefined,
    isFeasible: true,
    fits: true,
    isAffordable: true,
    verdictText: 'Yes — you can afford this',
    verdictSub: 'It fits inside your spare cash.',
    resultEyebrow: 'YOUR PLAN',
    headline: 'About 20 months to save it up',
    subheadline: 'Saving £400 a month gets you there.',
    contributionRowLabel: 'MONTHLY SAVING',
    targetRowLabel: 'LEFT TO SAVE',
    goalRowValue: 'Holiday — £10,000',
    savedRowLabel: 'ALREADY SAVED',
    // Kept null so these tests exercise the card, not the chart; ResultChart's
    // own branches are covered in ResultChart.test.tsx.
    projection: null,
    budget: budgetBreakdown(DEFAULT_STATE, 400),
    requiredTakeHomeMonthly: null,
    gap: null,
    ...overrides,
  }
}

/** Renders the card under a provider seeded with the fields it reads off state. */
function renderCard(result: DerivedResult, state: Partial<CalculatorState> = {}) {
  renderWithCalculator(<StandardResultCard result={result} scrollToIndex={noop} />, state)
}

/** The £ value rendered next to a breakdown label, or null when the row is absent. */
function rowValue(label: string): string | null {
  const labelEl = screen.queryByText(label)
  return labelEl?.nextElementSibling?.textContent ?? null
}

describe('StandardResultCard', () => {
  afterEach(() => {
    cleanup()
  })

  describe('the regular-saving row', () => {
    it('shows what the user already saves, so the deduction from spare cash is visible', () => {
      renderCard(savingsResult({ regularSaving: 300 }), { goalId: 'holiday' })
      expect(rowValue('REGULAR SAVING')).toBe('£300')
    })

    it('is left out when the user saves nothing, rather than showing a £0 row', () => {
      renderCard(savingsResult(), { goalId: 'holiday' })
      expect(screen.queryByText('REGULAR SAVING')).toBeNull()
    })
  })

  describe('the finance-only total rows', () => {
    it('omits TOTAL INTEREST and TOTAL COST for a plain savings goal', () => {
      renderCard(savingsResult(), { goalId: 'holiday', itemName: 'Japan trip' })

      expect(screen.queryByText('TOTAL INTEREST')).toBeNull()
      expect(screen.queryByText('TOTAL COST')).toBeNull()
      // The rows that don't depend on the finance branch are still there.
      expect(rowValue('SPARE CASH')).toBe('£1,200')
      expect(rowValue('MONTHLY SAVING')).toBe('£400')
    })

    it('renders both total rows for a finance-mode result', () => {
      renderCard(
        savingsResult({
          totalCost: 9600,
          interestPaid: 1600,
          contributionRowLabel: 'MONTHLY PAYMENT',
          targetRowLabel: 'AMOUNT BORROWED',
        }),
        { goalId: 'luxury', mode: 'monthly', itemName: 'Watch' },
      )

      expect(rowValue('TOTAL INTEREST')).toBe('£1,600')
      expect(rowValue('TOTAL COST')).toBe('£9,600')
    })

    it('renders TOTAL INTEREST as £0 when a 0% deal reports no interest', () => {
      // The pair is gated on totalCost alone, so a finance result costing no
      // more than the item must still show both rows, at £0.
      renderCard(savingsResult({ totalCost: 8000, interestPaid: 0 }), { goalId: 'luxury', mode: 'monthly' })

      expect(rowValue('TOTAL INTEREST')).toBe('£0')
      expect(rowValue('TOTAL COST')).toBe('£8,000')
    })

    it('falls back to £0 interest when only a total cost is reported', () => {
      // derive.ts sets totalCost and interestPaid together, so this covers the
      // card's own `interestPaid ?? 0` guard rather than a reachable state.
      renderCard(savingsResult({ totalCost: 8000, interestPaid: undefined }), { goalId: 'luxury', mode: 'monthly' })

      expect(rowValue('TOTAL INTEREST')).toBe('£0')
    })
  })

  describe('the GOAL and already-saved rows', () => {
    // deriveResult words both rows, since it knows the goal's kind (see
    // derive.test.ts). The card shows them as given, beside what's saved.
    it("shows the result's GOAL row and its already-saved label, with the savings from state", () => {
      renderCard(savingsResult({ goalRowValue: 'Emergency fund — £4,500 (6 mo)', savedRowLabel: 'ALREADY SET ASIDE' }), {
        goalId: 'emergency',
        savings: '500',
      })

      expect(rowValue('GOAL')).toBe('Emergency fund — £4,500 (6 mo)')
      expect(rowValue('ALREADY SET ASIDE')).toBe('£500')
      expect(screen.queryByText('ALREADY SAVED')).toBeNull()
    })
  })

  describe('the "Close the gap" panel (#443)', () => {
    /** A £600/month gap on a £2,000 take-home, measured against a £1,800/month plan. */
    const GAP: SpareCashGap = {
      monthly: 600,
      yardstick: { kind: 'plan', monthly: 1800 },
      overCommitted: 0,
      essentials: 800,
      regularSaving: 0,
      requiredTakeHomeMonthly: 2600,
    }

    it('is absent when there is no gap, even where the plan needs a take-home', () => {
      renderCard(savingsResult({ requiredTakeHomeMonthly: 1500, gap: null }), { goalId: 'holiday', takeHome: '2000' })

      expect(screen.queryByTestId('close-the-gap')).toBeNull()
      expect(screen.queryByText(/what salary would this take/i)).toBeNull()
    })

    it('renders the gap the result reports', () => {
      renderCard(savingsResult({ isAffordable: false, requiredTakeHomeMonthly: 2600, gap: GAP }), { goalId: 'holiday', takeHome: '2000' })

      expect(screen.getByRole('region', { name: 'Close the gap' })).toBeTruthy()
      expect(screen.getByTestId('close-the-gap-headline').textContent).toBe('£600/month more spare cash would do it.')
    })

    it('works the pay rise out under the loan and pension from "About your pay", and says so', () => {
      renderCard(savingsResult({ isAffordable: false, requiredTakeHomeMonthly: 2600, gap: GAP }), {
        goalId: 'holiday',
        takeHome: '2000',
        studentPlan: 'plan2',
        pensionArrangement: 'sacrifice',
      })

      expect(screen.getByText(/single PAYE salary, Plan 2 student loan, 5% salary sacrifice pension\./)).toBeTruthy()
      expect(screen.getByTestId('close-the-gap-earn').textContent).toMatch(/after tax, NI, student loan and pension/)
    })
  })

  describe('the chart', () => {
    it('is omitted entirely when there is nothing left to reach', () => {
      // An already-met goal: target 0, so no chart — but the breakdown still
      // reports the figures behind that verdict.
      renderCard(savingsResult({ target: 0, targetRowLabel: 'LEFT TO SAVE' }), { goalId: 'emergency' })

      expect(screen.queryByText('Where your money goes')).toBeNull()
      expect(rowValue('LEFT TO SAVE')).toBe('£0')
    })

    it('renders once there is a target to reach', () => {
      renderCard(savingsResult({ target: 8000 }), { goalId: 'holiday' })

      // With a null projection, ResultChart shows the budget view alone.
      expect(screen.getByText('Where your money goes')).toBeTruthy()
    })
  })

  it('passes the verdict through to the banner', () => {
    renderCard(savingsResult({ isAffordable: false, verdictText: 'Not yet', verdictSub: 'This one is a stretch.' }), {
      goalId: 'holiday',
    })

    const banner = screen.getByTestId('verdict-banner')
    expect(banner.textContent).toContain('Not yet')
    expect(banner.textContent).toContain('This one is a stretch.')
  })
})
