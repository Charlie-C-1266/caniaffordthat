import { ResultCard } from './ResultCard'
import { ResultChart } from './ResultChart'
import { SalaryFlip } from './SalaryFlip'
import { BreakdownBox } from '../BreakdownBox'
import { BreakdownRow } from '../BreakdownRow'
import { TotalRow } from '../TotalRow'
import { ResultActions } from './ResultActions'
import { useCalculator } from '../../state/calculatorContext'
import { fmt, num } from '../../lib/calculations'
import { accentColorFor, resultAccents } from '../../lib/mode'
import { currentPayOf } from '../../lib/reverse'
import { payProfileOf } from '../../lib/payProfile'
import type { DerivedResult } from '../../lib/derive'

interface StandardResultCardProps {
  result: DerivedResult
  scrollToIndex: (index: number) => void
}

/** The verdict, headline result, chart, breakdown, and share/edit actions for every non-vehicle goal. */
export function StandardResultCard({ result, scrollToIndex }: StandardResultCardProps) {
  const { state } = useCalculator()
  const accent = accentColorFor(state.mode)
  const { eyebrow: eyebrowColor, chart: currentBarColor } = resultAccents(result.isAffordable, accent)

  return (
    <ResultCard result={result} eyebrowColor={eyebrowColor}>
      {result.target > 0 && (
        <ResultChart
          projection={result.projection}
          budget={result.budget}
          chartTitle={state.mode === 'monthly' ? 'Balance repaid over time' : 'Savings balance over time'}
          accentColor={currentBarColor}
          newCostLabel={state.mode === 'monthly' ? 'Monthly payment' : 'Monthly saving'}
          months={result.months}
        />
      )}

      <BreakdownBox label="Plan breakdown">
        <BreakdownRow label="GOAL" value={result.goalRowValue} kind="text" />
        {/* Only shown when there is some, so a reader who saves nothing isn't
              asked to parse a £0 row before the figure that matters. */}
        {result.regularSaving > 0 && <BreakdownRow label="REGULAR SAVING" value={fmt(result.regularSaving)} kind="figure" />}
        <BreakdownRow label="SPARE CASH" value={fmt(result.spareCash)} kind="figure" />
        <BreakdownRow label={result.contributionRowLabel} value={fmt(result.contribution)} kind="figure" />
        {result.totalCost !== undefined && <BreakdownRow label="TOTAL INTEREST" value={fmt(result.interestPaid ?? 0)} kind="figure" />}
        {result.totalCost !== undefined && <BreakdownRow label="TOTAL COST" value={fmt(result.totalCost)} kind="figure" />}
        <BreakdownRow label={result.savedRowLabel} value={fmt(num(state.savings))} kind="figure" />
        <TotalRow label={result.targetRowLabel} value={fmt(result.target)} kind="figure" />
      </BreakdownBox>

      {result.requiredTakeHomeMonthly !== null && (
        <SalaryFlip
          requiredTakeHomeMonthly={result.requiredTakeHomeMonthly}
          current={currentPayOf(state)}
          profile={payProfileOf(state)}
          accentColor={eyebrowColor}
        />
      )}

      <ResultActions scrollToIndex={scrollToIndex} />
    </ResultCard>
  )
}
