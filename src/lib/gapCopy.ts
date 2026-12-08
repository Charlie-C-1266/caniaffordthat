import { fmt } from './calculations'
import { fmtAtLeastOnePound } from './resultCopy'
import { MIN_KEPT_TO_QUOTE, type CurrentPay, type SalaryFlip } from './reverse'
import type { PayProfile } from './deductions'
import type { TakeHomePlateau } from './salary'
import type { SpareCashGap } from './gap'

// The words of the "Close the gap" panel (#443). It leads with the extra
// spare cash a month a "No" needs, then gives two ways to find it: free it up
// from the budget, or earn it. The figures come from `spareCashGap` and the
// `salaryFlip` engine; only the sentences live here, so the panel component
// just lays them out.
//
// Every salary note says "on your payslip": the figures are right for this
// month's budget, and nothing here may suggest anyone ends the year worse off
// for earning more.

/** Rounds a gross salary to the nearest £100 — a "you'd need about £X" figure shouldn't imply pound-precision. */
export function roundSalary(n: number): number {
  return Math.round(n / 100) * 100
}

/** The gap a month as the headline shows it: to the pound, and never £0 (#335). */
export const gapFigure = (gap: SpareCashGap) => `${fmtAtLeastOnePound(gap.monthly)}/month`

/** Years in the affordability cap, as the panel names it. */
const capYears = (capMonths: number) => Math.round(capMonths / 12)

/**
 * What the gap is measured against. A share-of-spare-cash plan has no monthly
 * figure of its own, so it is measured against reaching the goal within the
 * 5-year cap at the share chosen. Every other plan is measured against its
 * own monthly figure. Where outgoings already exceed take-home, the sentence
 * also says how much of the gap only gets spare cash back to £0 (#356).
 */
export function yardstickLine(gap: SpareCashGap): string {
  const { yardstick } = gap
  const against =
    yardstick.kind === 'withinCap'
      ? `That's the extra it takes to reach your goal within ${capYears(yardstick.capMonths)} years, saving ${yardstick.ratePct}% of your spare cash.`
      : `That's the extra it takes to cover the ${fmt(yardstick.monthly)}/month your plan needs.`
  if (gap.overCommitted === 0) return against
  return `${against} It includes ${fmtAtLeastOnePound(gap.overCommitted)}/month to bring your outgoings back within your take-home pay.`
}

/**
 * The "free it up" route: spend less, or put less away elsewhere, naming the
 * user's own outgoings and regular saving where they entered any. With
 * neither, there is nothing in the budget to cut, and it says so.
 */
export function freeItUpLine(gap: SpareCashGap): string {
  const amount = fmtAtLeastOnePound(gap.monthly)
  const action = `Spend ${amount} less each month, or put ${amount} less away elsewhere.`
  const { essentials, regularSaving } = gap
  if (essentials > 0 && regularSaving > 0)
    return `${action} Your outgoings come to ${fmt(essentials)} a month, and you already put away ${fmt(regularSaving)}.`
  if (essentials > 0) return `${action} Your outgoings come to ${fmt(essentials)} a month.`
  if (regularSaving > 0) return `${action} You already put away ${fmt(regularSaving)} a month.`
  return "You haven't entered any outgoings or regular saving to cut back on, so earning it is the way to close this gap."
}

/** What comes off pay, in the words the "or earn it" sentence uses. */
export function afterDeductions(profile: PayProfile): string {
  const parts = ['tax', 'NI']
  if (profile.studentPlan !== 'none' || profile.postgradLoan) parts.push('student loan')
  if (profile.pension !== null) parts.push('pension')
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/** The "or earn it" route's wording. */
export interface EarnItWording {
  /** The pay rise, and the salary it's on. */
  sentence: string
  /**
   * Set when a salary below the user's own takes home enough on the payslip
   * while theirs doesn't, which only a take-home that dips can do.
   */
  lowerSalaryNote: string | null
}

/**
 * The pay rise that would take home the gap after tax, NI and any student
 * loan or pension: the `salaryFlip` engine's figure, worded as the old salary
 * panel worded it, so the two are the same for the same inputs.
 *
 * The rise is worked out from the salaries as they are displayed, never
 * rounded on its own (#358): the salary the user would land on, rounded to
 * £100, minus their own as shown — rounded to £100 when it's an estimate
 * (hence "roughly"), to the pound when they typed it. A rise the rounding
 * swallows reads "under £100", never £0. The salary landed on is the salary
 * needed, except where take-home dips and the lower-salary note quotes the
 * next one up instead.
 *
 * Where more than one salary gives the take-home entered, there is no telling
 * which one is the user's, so the salary needed is given without a rise.
 *
 * Called only for a plan with a gap, so `flip` always falls short.
 */
export function earnItWording(flip: SalaryFlip, current: CurrentPay, profile: PayProfile): EarnItWording {
  const deductions = afterDeductions(profile)
  const requiredGross = fmt(roundSalary(flip.requiredGross))
  if (flip.currentGross === null || flip.grossGap === null) {
    return {
      sentence: `A salary of about ${requiredGross} a year would take home enough after ${deductions}. More than one salary gives the take-home you entered, so we can't estimate yours or the pay rise. Switch to “Annual salary” on the Budget step to compare.`,
      lowerSalaryNote: null,
    }
  }

  const typed = current.kind === 'salary'
  const shownCurrent = typed ? Math.round(flip.currentGross) : roundSalary(flip.currentGross)
  const shownLanding = roundSalary(flip.currentGross + flip.grossGap)
  const yourSalary = typed ? `your ${fmt(shownCurrent)} salary` : `your estimated ${fmt(shownCurrent)}`
  const rise = shownLanding - shownCurrent
  const sentence =
    rise > 0
      ? `${typed ? 'About' : 'Roughly'} ${fmt(rise)}/yr more salary would take home that much more after ${deductions}, on ${yourSalary}.`
      : `A pay rise of under £100/yr would take home that much more after ${deductions}, on ${yourSalary}.`
  // Only possible where take-home dips: the lowest salary that takes home
  // enough sits below the user's, yet their own take-home falls short.
  const lowerSalaryNote =
    flip.requiredGross < flip.currentGross
      ? `On your payslip, a salary of about ${requiredGross} also takes home enough, but from ${yourSalary} the next salary that does is about ${fmt(shownLanding)}.`
      : null
  return { sentence, lowerSalaryNote }
}

/** The note for a stretch of pay below the salary needed that takes home no more than its start does. */
export function plateauNote(plateau: TakeHomePlateau, requiredGross: number): string {
  const peak = fmt(roundSalary(plateau.from))
  return `On your payslip, pay between about ${peak} and ${fmt(roundSalary(plateau.to))} takes home no more than ${peak} does, so the first salary past that stretch to take home enough is about ${fmt(roundSalary(requiredGross))}.`
}

/** The £100k "tax trap" note, for a salary needed inside the personal-allowance taper. */
export function taperNote(salaryPerTakeHome: number | null): string {
  return `This lands in the £100k “tax trap”, where the personal allowance tapers away — ${
    salaryPerTakeHome === null
      ? `on your payslip you keep less than ${Math.round(MIN_KEPT_TO_QUOTE * 100)}p of each extra £1 of salary here.`
      : `every extra £1 of take-home here needs about £${salaryPerTakeHome.toFixed(2)} of salary.`
  }`
}

/** Where the salary needed sits against the UK median full-time salary. */
export function medianLine(flip: SalaryFlip): string {
  const median = fmt(flip.medianFullTimeSalary)
  const salary = fmt(roundSalary(flip.requiredGross))
  return flip.vsMedian === 'about'
    ? `That's a salary of about ${salary}, around the UK median full-time salary of ${median}.`
    : `That's a salary of about ${salary}, ${flip.vsMedian} the UK median full-time salary of ${median}.`
}
