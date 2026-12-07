import { addMonths, addMonthsShort, fitsWithin } from './calculations'

// The month-by-month projection behind the result screen's chart and table.
// Extracted here (rather than left inline in derive.ts / vehicle.ts) so the
// result views — the balance chart and the projection table — both read the
// *same* series, and so the series carries the actual £ balance at each
// month, not just a chart height.

/** Longest span the result chart draws month-by-month for; longer plans are truncated and flagged via `hasOverflow`. Exported so the "chart capped at N months" caption can't drift from the actual cap. */
export const CHART_MONTHS_CAP = 24

/** One month of the projection: the £ progress towards the goal. Month 0 is "now" (nothing saved / repaid yet). */
export interface ProjectionPoint {
  month: number
  /** £ progress so far: amount saved (saving plans) or amount repaid (finance plans). */
  value: number
  /** "Month Year" label for this point, e.g. "September 2027". */
  dateLabel: string
  /** The same date abbreviated, e.g. "Sept 2027": what the projection table shows, so it fits a phone (#397). */
  shortDateLabel: string
}

/** The full month-by-month projection the result screen renders two ways. */
export interface Projection {
  /** Whether `value` counts up saved money towards a target, or down-owed money repaid. Drives the chart/table wording ("saved" vs "repaid"). */
  kind: 'save' | 'finance'
  /** Points from month 0 (now) to the charted horizon, inclusive. */
  points: ProjectionPoint[]
  /** The £ value the chart tops out at (100%): the amount to save, or the amount financed. A PCP tops out below it, since the balloon is never repaid. */
  target: number
  /** The plan's true length in months (may exceed the charted horizon). */
  months: number
  /** True when the true term runs past `CHART_MONTHS_CAP`, so the chart is truncated. */
  hasOverflow: boolean
  /** Label for the final charted month — the goal date, or "<cap date>+" when truncated. */
  endLabel: string
}

/** The point `month` months from now, with both of its date labels. */
function pointAt(month: number, value: number): ProjectionPoint {
  return { month, value, dateLabel: addMonths(month), shortDateLabel: addMonthsShort(month) }
}

/** Label for the last charted month: the real end date, or the capped date with a "+" when the plan runs longer than the chart shows. */
function horizonLabel(months: number): string {
  return months <= CHART_MONTHS_CAP ? addMonths(months) : `${addMonths(CHART_MONTHS_CAP)}+`
}

/**
 * A savings plan's projection: a balance compounding up from £0 towards
 * `target` at `growthPct` APR, `contribution` added each month. `value` is the
 * balance saved so far (capped at the target so the final month reads as
 * "goal reached", not a fractional overshoot). The cap applies once the
 * balance reaches the target to the penny, the same test `monthsToSave` stops
 * on, so the chart's last month reads as the goal exactly when the headline
 * says it is reached (#390).
 */
export function savingProjection(target: number, contribution: number, growthPct: number, months: number): Projection {
  // Purely defensive: every call site already floors `months` at 1 — derive.ts
  // only projects when `target > 0`, so `monthsToSave` returns >= 1 there (its
  // loop runs at least once) and its other branches pass `Math.max(1, ...)`;
  // vehicle.ts passes `Math.max(1, state.term)`. So `months === 0` (the only
  // value this `|| 1` catches, since a negative stays truthy) is unreachable
  // in production — projection.test.ts calls in with 0 directly to pin it down.
  const cap = Math.min(months, CHART_MONTHS_CAP) || 1
  const i = growthPct / 100 / 12
  const points: ProjectionPoint[] = [pointAt(0, 0)]
  let bal = 0
  for (let k = 1; k <= cap; k++) {
    bal = bal * (1 + i) + contribution
    points.push(pointAt(k, fitsWithin(target, bal) ? target : bal))
  }
  return { kind: 'save', points, target, months, hasOverflow: months > CHART_MONTHS_CAP, endLabel: horizonLabel(months) }
}

/**
 * A finance plan's projection: the amount repaid, climbing from £0 towards the
 * `principal` as the outstanding balance amortises down at `growthPct` APR,
 * `payment` paid each month. A PCP payment amortises only down to its balloon,
 * so the repaid amount honestly tops out below the principal.
 */
export function financeProjection(principal: number, payment: number, growthPct: number, months: number): Projection {
  // Defensive in the same way as savingProjection's `|| 1` above: derive.ts and
  // vehicle.ts both pass a `months` already floored at 1, so this never fires.
  const cap = Math.min(months, CHART_MONTHS_CAP) || 1
  const i = growthPct / 100 / 12
  const points: ProjectionPoint[] = [pointAt(0, 0)]
  let bal = principal
  for (let k = 1; k <= cap; k++) {
    bal = bal * (1 + i) - payment
    points.push(pointAt(k, principal - Math.max(0, bal)))
  }
  return {
    kind: 'finance',
    points,
    target: principal,
    months,
    hasOverflow: months > CHART_MONTHS_CAP,
    endLabel: horizonLabel(months),
  }
}
