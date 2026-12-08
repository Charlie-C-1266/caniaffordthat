import { num, fmt, monthsToSave, contributionForGoal, paymentForFinance, fitsWithin } from './calculations'
import { goalById } from './goals'
import { committedOutgoingsOf, monthlyOutgoingsOf, regularSavingOf, spareCashOf } from './budget'
import { displayItemName } from './fields'
import { AFFORDABILITY_MONTHS_CAP } from './affordability'
import { resultCopy, type ResultKind } from './resultCopy'
import { budgetBreakdown, type BudgetBreakdown } from './budgetSplit'
import { financeProjection, savingProjection, type Projection } from './projection'
import { spareCashGap, type SpareCashGap } from './gap'
import type { CalculatorState } from '../state/types'

// The affordability result for the current state. What it's built from lives
// beside it: the budget sums in budget.ts, how comfortably a commitment fits
// in affordability.ts, and the result's wording in resultCopy.ts.

export interface DerivedResult {
  spareCash: number
  /** What the user already saves each month, carried through so the result can show it alongside the essentials it sits next to. */
  regularSaving: number
  /** The full goal amount before subtracting anything already saved (item price, or the emergency fund's derived target). */
  grossTarget: number
  target: number
  months: number
  contribution: number
  totalCost: number | undefined
  interestPaid: number | undefined
  isFeasible: boolean
  fits: boolean
  isAffordable: boolean
  verdictText: string
  verdictSub: string
  resultEyebrow: string
  headline: string
  subheadline: string
  contributionRowLabel: string
  targetRowLabel: string
  /** The breakdown's GOAL row: what the plan is for, and its full amount. The emergency fund has no item name, so it names the fund and its months of cover. */
  goalRowValue: string
  /** Label for the breakdown row of money already put towards the goal. */
  savedRowLabel: string
  /** Month-by-month series behind the balance chart and projection table; `null` when there's nothing to project (not feasible, or the target's already met). */
  projection: Projection | null
  /** How the monthly commitment sits within the budget — the data behind the budget donut. */
  budget: BudgetBreakdown
  /** Monthly take-home the plan needs to be affordable; `null` when income doesn't affect the verdict (a fixed-amount save that runs past the 60-month cap, or the emergency fund's fixed amount) or there's no target. */
  requiredTakeHomeMonthly: number | null
  /** The extra spare cash a month a "No" needs, for the "Close the gap" panel; `null` when there is no gap to close (#443). */
  gap: SpareCashGap | null
}

/**
 * The least spare cash, in whole pence, whose `ratePct`% reaches `target`
 * within the 60-month cap: the reverse of the share-of-spare-cash verdict,
 * for the "Close the gap" panel and its pay rise.
 *
 * Worked to the penny rather than left as the exact annuity figure, because
 * the verdict reaches its target to the penny (#390) and the flip compares
 * take-home to the penny (#388). Left exact, a £200,736.01 plan at 100% of
 * £3,345.60 spare cash needs £3,345.6002 a month: the flip called that
 * covered while the verdict, a penny short after 60 months, said "No". So the
 * figure is rounded up to a whole penny, then walked down while a penny less
 * still reaches the target to the penny. That walk only ever takes a step at
 * a small share, where a penny of spare cash is less than half a penny of
 * saving a month and so can vanish into the balance's rounding.
 */
function leastSpareCashReaching(target: number, ratePct: number, growth: number): number {
  const share = ratePct / 100
  const exact = contributionForGoal(target, AFFORDABILITY_MONTHS_CAP, growth) / share
  // Snapped to a millionth of a pound before rounding up, so noise a hair
  // above a whole penny doesn't ask for a penny more than the plan needs.
  let pence = Math.ceil(Math.round(exact * 1_000_000) / 10_000)
  // Stops by £0 at the latest: nothing saved never reaches a target above £0.
  while (monthsToSave(target, ((pence - 1) / 100) * share, growth) <= AFFORDABILITY_MONTHS_CAP) pence--
  return pence / 100
}

/**
 * Computes the full affordability result for the current state, porting the
 * design prototype's `renderVals()` calculation block verbatim (down to the
 * exact verdict thresholds and copy). Returns `null` when the required fields
 * aren't filled in yet — take-home pay plus either an item price or (for the
 * price-less emergency fund) enough outgoings to derive a target; callers
 * should show the "fill these in first" fallback in that case.
 */
export function deriveResult(state: CalculatorState): DerivedResult | null {
  // The emergency fund has no price: its target is derived from essential
  // monthly spending x coverMonths, and it is always a saving goal — you
  // cannot finance a cash buffer, so the mode toggle never applies to it.
  const goal = goalById(state.goalId)
  const isEmergency = goal?.kind === 'emergency'
  const isFinance = !isEmergency && state.mode === 'monthly'
  // You cannot finance a cash buffer, so the fund is saving whatever `mode`
  // says. Reading `state.mode === 'save'` directly left a gap: an emergency
  // state carrying `mode: 'monthly'` matched no saving branch and fell into
  // the finance one, which quoted a loan repayment under saving copy (#342).
  // `hydrateStateFromUrl` no longer lets a link do that, and this makes the
  // maths safe for any other path that builds state.
  const isSave = isEmergency || state.mode === 'save'
  // The emergency fund is save-only but honours the same duration/goal-date
  // toggle as other saving goals, so its plan flavour follows saveFlavor too.
  const isDuration = isSave && state.saveFlavor === 'duration'
  const isGoal = isSave && state.saveFlavor === 'goal'

  const savings = num(state.savings)
  const essentialSpend = monthlyOutgoingsOf(state)
  const regularSaving = regularSavingOf(state)
  // The affordability boundary is take-home less *everything* committed, so
  // the reverse "what salary?" maths below has to add back the same figure
  // spareCashOf subtracts — essentials alone would understate it.
  const committedSpend = committedOutgoingsOf(state)

  const takeHome = num(state.takeHome)
  const grossTarget = isEmergency ? state.coverMonths * essentialSpend : num(state.itemPrice)
  // Gate on a meaningful target plus take-home: item price for standard goals,
  // or coverMonths x essentials for the emergency fund.
  if (!(takeHome > 0 && grossTarget > 0)) return null

  const spareCash = spareCashOf(state)
  // Rounded to the penny before clamping (#406). The emergency fund's target
  // is `coverMonths x essentials`, and multiplying pence values leaves
  // floating-point noise: a cushion of exactly 3 x £1,160.90 against £3,482.70
  // saved came out as 4.5e-13 rather than 0, so a fund the user had already
  // filled was still told to save for "1 month". Money is only ever meaningful
  // to the penny, and `monthsAlreadyCovered` in resultCopy.ts already works
  // that way for the same reason.
  const target = Math.max(0, Math.round((grossTarget - savings) * 100) / 100)

  let months = 0
  let contribution = 0
  let isFeasible = false
  let fits = true
  let totalCost: number | undefined
  let interestPaid: number | undefined

  if (isDuration) {
    // The monthly saving is either a share of spare cash or a fixed amount the
    // user typed — both feed the same "how long to reach the target" maths.
    // Nothing left to save means nothing to put aside each month (#343), so
    // the breakdown row and budget donut don't claim money the plan doesn't need.
    contribution = target === 0 ? 0 : state.rateMode === 'amount' ? num(state.monthlyAmount) : spareCash * (state.rate / 100)
    months = monthsToSave(target, contribution, state.growth)
    isFeasible = months !== Infinity
    // A share of spare cash can never exceed it, so percent mode always fits
    // by construction. A typed fixed amount can, and used to be waved through
    // as affordable while the Plan step's own caption said "That's more than
    // your £2,000 spare cash a month" (#349) — the same question every other
    // flow asks of a committed £/month. Asked to the penny (#388), so pence
    // outgoings can't turn an exact fit into "No".
    fits = state.rateMode === 'amount' ? fitsWithin(contribution, spareCash) : true
  } else if (isGoal) {
    months = Math.max(1, state.goalMonths)
    contribution = contributionForGoal(target, months, state.growth)
    isFeasible = true
    fits = fitsWithin(contribution, spareCash)
  } else {
    months = Math.max(1, state.term)
    contribution = paymentForFinance(target, months, state.growth)
    totalCost = contribution * months
    interestPaid = Math.max(0, totalCost - target)
    isFeasible = true
    fits = fitsWithin(contribution, spareCash)
  }

  // The month-by-month series behind the balance chart, projection table and
  // legacy bars — only when there's actually something to project (a feasible
  // plan reaching for a target that isn't already met).
  const projection =
    isFeasible && target > 0
      ? isFinance
        ? financeProjection(target, contribution, state.growth, months)
        : savingProjection(target, contribution, state.growth, months)
      : null

  // The take-home the plan needs to be affordable, which the "Close the gap"
  // panel measures the gap from and turns into a pay rise. Each mode's affordability boundary reverses differently:
  //  - fixed monthly commitment (goal-date save, finance): the commitment must
  //    fit spare cash, so required take-home = essentials + the commitment.
  //  - share-of-spare-cash saving: the plan is affordable within the 60-month
  //    cap, so required take-home = essentials + the spare cash whose `rate`%
  //    reaches the target in 60 months.
  //  - fixed-amount saving: the amount must fit spare cash (#349), so required
  //    take-home = essentials + the amount, as for a goal-date save (#392).
  //    Only while the plan finishes within the 60-month cap, though: a plan
  //    that takes longer (a £0 or blank amount, which never finishes, included)
  //    is a "No" at any income, because a higher income doesn't shorten it,
  //    so there's nothing to reverse and it's left null.
  //    The emergency fund's fixed amount is left null too, for the same
  //    reason: its duration verdict reads only the timeline, never spare cash.
  let requiredTakeHomeMonthly: number | null = null
  if (target > 0) {
    if (isDuration) {
      if (state.rateMode === 'percent' && state.rate > 0) {
        requiredTakeHomeMonthly = committedSpend + leastSpareCashReaching(target, state.rate, state.growth)
      } else if (state.rateMode === 'amount' && !isEmergency && months <= AFFORDABILITY_MONTHS_CAP) {
        requiredTakeHomeMonthly = committedSpend + contribution
      }
    } else {
      requiredTakeHomeMonthly = committedSpend + contribution
    }
  }

  // All the presentation copy for the result is built per "kind" (emergency /
  // duration / goal-date / finance), so each mode's headline, sub-copy, and
  // verdict live together rather than spread across three parallel branches.
  const kind: ResultKind = isEmergency ? 'emergency' : isFinance ? 'finance' : isGoal ? 'goal' : 'duration'
  const { isAffordable, headline, subheadline, verdictText, verdictSub, resultEyebrow } = resultCopy(kind, {
    months,
    contribution,
    target,
    grossTarget,
    savings,
    spareCash,
    essentialSpend,
    regularSaving,
    takeHome,
    // The gap spareCashOf floors away, so the copy can name why there is
    // nothing to save from rather than guessing at the timeline (#356).
    // Rounded to the penny: the money fields hold pence, and outgoings that
    // exactly match take-home can otherwise sum to a hair over it.
    outgoingsShortfall: Math.max(0, Math.round((committedSpend - takeHome) * 100) / 100),
    isFeasible,
    fits,
    isGoal,
    coverMonths: state.coverMonths,
    growth: state.growth,
    rateMode: state.rateMode,
  })

  return {
    spareCash,
    regularSaving,
    grossTarget,
    target,
    months,
    contribution,
    totalCost,
    interestPaid,
    isFeasible,
    fits,
    isAffordable,
    verdictText,
    verdictSub,
    resultEyebrow,
    headline,
    subheadline,
    contributionRowLabel: isFinance ? 'MONTHLY PAYMENT' : 'MONTHLY SAVING',
    targetRowLabel: isFinance ? 'AMOUNT TO FINANCE' : 'AMOUNT LEFT TO SAVE',
    goalRowValue: isEmergency
      ? `${goal.name} — ${fmt(grossTarget)} (${state.coverMonths} mo)`
      : `${displayItemName(state.itemName, goal?.name ?? 'Your goal')} — ${fmt(grossTarget)}`,
    savedRowLabel: isEmergency ? 'ALREADY SET ASIDE' : 'ALREADY SAVED',
    projection,
    budget: budgetBreakdown(state, contribution),
    requiredTakeHomeMonthly,
    // Measured against the 5-year cap in a share-of-spare-cash plan, which
    // has no monthly figure of its own, and against the plan's own monthly
    // figure everywhere else.
    gap: spareCashGap({
      isAffordable,
      requiredTakeHomeMonthly,
      takeHome,
      essentials: essentialSpend,
      regularSaving,
      yardstick:
        isDuration && state.rateMode === 'percent'
          ? { kind: 'withinCap', ratePct: state.rate, capMonths: AFFORDABILITY_MONTHS_CAP }
          : { kind: 'plan', monthly: contribution },
    }),
  }
}
