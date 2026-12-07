import { ResultCard } from './ResultCard'
import { ResultChart } from './ResultChart'
import { SalaryFlip } from './SalaryFlip'
import { BreakdownBox } from '../BreakdownBox'
import { BreakdownRow } from '../BreakdownRow'
import { TotalRow } from '../TotalRow'
import { ResultActions } from './ResultActions'
import { TextLink } from '../TextLink'
import { useCalculator } from '../../state/calculatorContext'
import { fmt, fmtPenceIfAny } from '../../lib/calculations'
import { accentColorFor, resultAccents } from '../../lib/mode'
import { currentPayOf } from '../../lib/reverse'
import { payProfileOf } from '../../lib/payProfile'
import { financeRowLabel } from '../../lib/vehicle'
import { displayItemName } from '../../lib/fields'
import type { VehicleResult } from '../../lib/vehicle'

interface VehicleResultCardProps {
  result: VehicleResult
  scrollToIndex: (index: number) => void
}

/**
 * The vehicle flow's result: the verdict on the *total* monthly cost, an
 * itemised monthly-costs box (finance payment + fuel, maintenance, insurance,
 * tax), the shape of the deal itself (deposit, amount financed, any balloon,
 * total payable), and the caveats — including the depreciation-curve caveat
 * whenever the balloon is our estimate rather than a lender's quote.
 *
 * When nothing is borrowed — cash, or a finance method whose deposit /
 * part-exchange covers the price — there's no agreement to show, so the deal
 * box ends at what's due upfront instead (#350). Those figures keep their
 * pence when there are any, so a few pence still owed never reads as £0 (#373).
 */
export function VehicleResultCard({ result, scrollToIndex }: VehicleResultCardProps) {
  const { state } = useCalculator()
  const accent = accentColorFor(state.mode)
  const { eyebrow: eyebrowColor, chart: currentBarColor } = resultAccents(result.isAffordable, accent)
  const carLabel = displayItemName(state.itemName, 'Vehicle')
  // A finance method with nothing to borrow has no payment, term, APR or
  // final payment to show, so it takes the cash layout (#350).
  const nothingFinanced = result.method === 'cash' || result.principal === 0
  // Pence only on the layout without an agreement: the finance figures keep
  // whole pounds.
  const money = nothingFinanced ? fmtPenceIfAny : fmt

  return (
    <ResultCard result={result} eyebrowColor={eyebrowColor}>
      <ResultChart
        projection={result.projection}
        budget={result.budget}
        chartTitle="Balance repaid over time"
        accentColor={currentBarColor}
        newCostLabel="Total car cost"
        months={result.termMonths}
      />

      <BreakdownBox heading="Monthly costs">
        {!nothingFinanced && (
          <BreakdownRow label={financeRowLabel(result.method).toUpperCase()} value={fmt(result.financeMonthly)} kind="figure" />
        )}
        <BreakdownRow label="FUEL" value={fmt(result.running.fuel)} kind="figure" />
        <BreakdownRow label="MAINTENANCE" value={fmt(result.running.maintenance)} kind="figure" />
        <BreakdownRow label="INSURANCE" value={fmt(result.running.insurance)} kind="figure" />
        <BreakdownRow label="ROAD TAX" value={fmt(result.running.tax)} kind="figure" />
        <TotalRow label="TOTAL / MONTH" value={fmt(result.totalMonthly)} kind="figure" />
        {result.regularSaving > 0 && <BreakdownRow label="REGULAR SAVING" value={fmt(result.regularSaving)} kind="figure" />}
        <BreakdownRow label="YOUR SPARE CASH" value={fmt(result.spareCash)} kind="figure" />
      </BreakdownBox>

      <BreakdownBox heading="The deal">
        <BreakdownRow label="CAR" value={`${carLabel} — ${money(result.price)}`} kind="text" />
        <BreakdownRow label="DEPOSIT / PART-EX" value={money(result.deposit)} kind="figure" />
        {nothingFinanced ? (
          // `principal` is what's left after the deposit / part-exchange: the
          // cash handed over on the day, and £0 for a covered finance deal
          // (whose `upfront` is the deposit itself, already shown above).
          <TotalRow label="DUE UPFRONT" value={money(result.principal)} kind="figure" />
        ) : (
          <>
            <BreakdownRow label="AMOUNT FINANCED" value={fmt(result.principal)} kind="figure" />
            <BreakdownRow label="TERM" value={`${result.termMonths} months`} kind="figure" />
            <BreakdownRow label="APR" value={`${result.aprPct}%`} kind="figure" />
            {result.balloon !== null && (
              <BreakdownRow
                label={result.balloonIsEstimate ? 'FINAL PAYMENT (EST.)' : 'FINAL PAYMENT'}
                value={fmt(result.balloon)}
                kind="figure"
              />
            )}
            <BreakdownRow label="TOTAL INTEREST" value={fmt(result.interestPaid)} kind="figure" />
            <TotalRow
              label={result.method === 'pcp' ? 'TOTAL IF YOU KEEP IT' : 'TOTAL PAYABLE'}
              value={fmt(result.totalPayable)}
              kind="figure"
            />
          </>
        )}
      </BreakdownBox>

      {result.notes.length > 0 && (
        <div data-testid="vehicle-caveats" style={{ margin: '0 0 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {result.notes.map((note) => (
            <div
              key={note}
              style={{
                fontSize: 'var(--fs-helper)',
                color: 'var(--text-tertiary)',
                lineHeight: 1.45,
                paddingLeft: 12,
                borderLeft: '2px solid var(--tile-border)',
              }}
            >
              {note}
            </div>
          ))}
        </div>
      )}

      <SalaryFlip
        requiredTakeHomeMonthly={result.requiredTakeHomeMonthly}
        current={currentPayOf(state)}
        profile={payProfileOf(state)}
        accentColor={eyebrowColor}
      />

      <div style={{ marginBottom: 16, fontSize: 'var(--fs-helper)', fontWeight: 600 }}>
        <TextLink href="/methodology/vehicle/" newTab>
          See exactly how these numbers are worked out →
        </TextLink>
      </div>

      <ResultActions scrollToIndex={scrollToIndex} />
    </ResultCard>
  )
}
