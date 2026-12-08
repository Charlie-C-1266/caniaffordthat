import { shortfallOf } from './calculations'

// The "Close the gap" figure (#443): how much more spare cash a month would
// turn a "No" into a "Yes". Every verdict compares spare cash with what the
// plan needs, so this is the same comparison read the other way round, and
// it is worked from the same whole pence (`shortfallOf`, after #442's
// `fitsWithin`), so the panel and the verdict can never disagree about it.
//
// Pure, and built by deriveResult and deriveVehicleResult alongside the
// verdict. The panel that shows it only reads the result: it decides nothing.

/**
 * What the gap is measured against, so the panel can say so.
 *
 * - `plan`: the user's own monthly figure — a fixed amount saved, the saving
 *   a goal date needs, a finance payment, or a car's total monthly cost.
 * - `withinCap`: a share-of-spare-cash duration plan, which has no monthly
 *   figure of its own. Its gap is the spare cash whose chosen share reaches
 *   the goal within the 5-year affordability cap.
 */
export type GapYardstick = { kind: 'plan'; monthly: number } | { kind: 'withinCap'; ratePct: number; capMonths: number }

/** Everything the "Close the gap" panel shows, and nothing it has to work out. */
export interface SpareCashGap {
  /** The extra spare cash a month that would close the gap, to the penny. Always above zero. */
  monthly: number
  yardstick: GapYardstick
  /**
   * The part of `monthly` that only brings spare cash back up to £0, where
   * committed outgoings already exceed take-home (#356). 0 otherwise.
   */
  overCommitted: number
  /** The user's essential outgoings a month, which the "free it up" route names. */
  essentials: number
  /** What the user already puts away each month, which the "free it up" route names. */
  regularSaving: number
  /** The take-home the plan needs, which the "or earn it" route turns into a pay rise. */
  requiredTakeHomeMonthly: number
}

/** What `spareCashGap` reads from a result in progress. */
export interface SpareCashGapInput {
  /** The verdict. A plan judged "Yes" has no gap, whatever else is true. */
  isAffordable: boolean
  /** The take-home the plan needs, or `null` when no extra spare cash would change the verdict. */
  requiredTakeHomeMonthly: number | null
  takeHome: number
  essentials: number
  regularSaving: number
  yardstick: GapYardstick
}

/**
 * The gap for a result, or `null` when there is none to close.
 *
 * There is none when the verdict is already "Yes", or when more spare cash
 * would not change it (`requiredTakeHomeMonthly` is `null`: a fixed amount
 * that runs past the 5-year cap, or the emergency fund's fixed amount). Both
 * conditions are checked, so the panel can never appear beside a "Yes".
 *
 * The gap is the take-home the plan needs minus the take-home there is. While
 * spare cash is positive that is simply what the plan needs minus spare cash,
 * the verdict's own "£X more than your spare cash"; where outgoings already
 * exceed take-home it also covers getting spare cash back to £0.
 */
export function spareCashGap({
  isAffordable,
  requiredTakeHomeMonthly,
  takeHome,
  essentials,
  regularSaving,
  yardstick,
}: SpareCashGapInput): SpareCashGap | null {
  if (isAffordable || requiredTakeHomeMonthly === null) return null
  const monthly = shortfallOf(requiredTakeHomeMonthly, takeHome)
  if (monthly === 0) return null
  return {
    monthly,
    yardstick,
    overCommitted: shortfallOf(essentials + regularSaving, takeHome),
    essentials,
    regularSaving,
    requiredTakeHomeMonthly,
  }
}
