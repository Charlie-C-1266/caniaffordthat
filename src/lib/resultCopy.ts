import { fmt, addMonths, fitsWithin, shortfallOf } from './calculations'
import { AFFORDABILITY_MONTHS_CAP, fitReading, type FitReadingInput } from './affordability'
import type { RateMode } from '../state/types'

// The words of every standard result: its headline, sub-copy and verdict, per
// kind of plan, and the shared sentences the vehicle flow reuses. The numbers
// come from deriveResult in derive.ts, and how comfortably a commitment fits
// comes from affordability.ts.

/** Which result presentation a plan gets. Adding a new bespoke flow (e.g. car finance) means adding a kind and a builder, not threading another branch through five parallel ternaries. */
export type ResultKind = 'emergency' | 'duration' | 'goal' | 'finance'

/** The verdict + copy fields `deriveResult` shows, all decided together per kind. */
interface ResultCopy {
  isAffordable: boolean
  headline: string
  subheadline: string
  verdictText: string
  verdictSub: string
  resultEyebrow: string
}

/** The computed numbers each copy builder reads (a slice of the in-progress result). */
interface CopyContext {
  months: number
  contribution: number
  target: number
  grossTarget: number
  /** What the user has already put towards the goal — quoted when it covers the whole target. */
  savings: number
  spareCash: number
  essentialSpend: number
  /** What the user already saves each month — the reversible headroom behind the pause hints. */
  regularSaving: number
  takeHome: number
  /**
   * How far committed outgoings overshoot take-home pay, floored at 0 — the
   * figure `spareCashOf` throws away when it floors spare cash at £0. It is
   * what tells "there is nothing to save from" apart from "the plan is too
   * slow", which otherwise reach the same infeasible branch (#356).
   */
  outgoingsShortfall: number
  isFeasible: boolean
  fits: boolean
  /** Emergency fund only: goal-date sub-mode vs the open-ended "how long" one. */
  isGoal: boolean
  coverMonths: number
  growth: number
  /**
   * Duration plans only: whether the monthly saving is a share of spare cash
   * or a fixed £ figure the user typed — so advice to save more names the
   * thing they can actually change (#382).
   */
  rateMode: RateMode
}

const monthsLabel = (n: number) => `${n} month${n === 1 ? '' : 's'}`

/** A no-break space (U+00A0): joins two words so a line can't break between them. */
const NBSP = '\u00a0'

/**
 * The how-long headline, "10 months — September 2027", tied together so it can
 * only break after the dash (#361). At 320px it used to break wherever it ran
 * out of room: "3 months — February 2027" took four lines with the "—" alone
 * on one of them. Now the count, "months" and the dash are one unit and the
 * month and year another, so it is one line where there is room and two
 * ("10 months —" / "September 2027") where there isn't — never a dash
 * starting a line, or sitting on one by itself. ResultHeadline sizes the text
 * so the longer unit always fits a line.
 */
export const durationHeadline = (months: number) =>
  `${monthsLabel(months).replace(' ', NBSP)}${NBSP}— ${addMonths(months).replace(' ', NBSP)}`

/**
 * How to tell a duration plan to save faster, in the terms of the control the
 * user set: a share of spare cash in percent mode, or a plain £ figure in
 * fixed-amount mode, where there is no share to raise (#382).
 */
const savingMoreEachMonth = (rateMode: RateMode) => (rateMode === 'percent' ? 'saving a bigger share each month' : 'saving more each month')

/**
 * A figure a verdict has already decided is positive, written so it can never
 * read as £0.
 *
 * `fmt` rounds to whole pounds, so a commitment that misses spare cash by
 * under 50p produced "No — that's a stretch." above "£500/month is £0 more
 * than your spare cash" — the verdict and its own explanation contradicting
 * each other (#335).
 *
 * It rounds to the nearest pound like every other figure on the card, with a
 * floor of £1. Rounding every gap *up* would also avoid the £0, but the
 * sentence would stop adding up: £1,200.25 against £1,000 spare would read
 * "£1,200/month is £201 more", and floating-point noise on an exact £900 gap
 * (900.0000000000001) would make it £901. Falling back to pence would put one
 * exact figure in a sentence of rounded ones.
 *
 * Used for every such figure, so they cannot drift apart: the shortfall in
 * `commitmentFitSub`, the emergency fund's goal-date shortfall, and the
 * reversible saving the pause hints quote — which `pausingWouldClose` has
 * already established is above zero, and where "paused the £0/month you
 * currently save" would be just as nonsensical. The "Close the gap" panel's
 * monthly gap uses it too (#358, #443).
 */
export const fmtAtLeastOnePound = (n: number) => fmt(Math.max(1, n))

/** Standard "Yes / No" verdict shared by every non-emergency kind (and the vehicle flow). */
export const withinReachVerdict = (isAffordable: boolean) => (isAffordable ? "Yes — it's within reach." : "No — that's a stretch.")

/** What a "does this fit?" verdict needs to describe the commitment honestly. */
interface FitCopyInput extends FitReadingInput {
  /** What the user already saves each month — the headroom they could free up by pausing it. */
  regularSaving: number
}

/**
 * Whether pausing the regular saving would close the gap — the shared
 * condition behind both pause hints. The bound is inclusive: saving exactly
 * the shortfall still covers it.
 */
function pausingWouldClose(shortfall: number, regularSaving: number): boolean {
  return regularSaving > 0 && fitsWithin(shortfall, regularSaving)
}

/**
 * Regular saving is the one committed outgoing in this budget that is
 * genuinely reversible — nobody can pause their rent, but anyone can pause an
 * ISA standing order. So when a plan misses only by an amount the user is
 * already putting away, saying so is more useful than a flat "no". Returns a
 * trailing sentence, or '' when they save nothing or pausing it still would
 * not close the gap.
 */
export function pauseSavingHint(shortfall: number, regularSaving: number): string {
  if (!pausingWouldClose(shortfall, regularSaving)) return ''
  return ` It would fit if you paused the ${fmtAtLeastOnePound(regularSaving)}/month you currently save.`
}

/**
 * The emergency fund's wording of the same hint. "Other savings" rather than
 * "you currently save" because on this goal the field cannot mean cushion
 * money — see the note beside the goal-date verdict in `emergencyCopy`.
 */
export function pauseOtherSavingHint(shortfall: number, regularSaving: number): string {
  if (!pausingWouldClose(shortfall, regularSaving)) return ''
  return ` It would fit if you paused the ${fmtAtLeastOnePound(regularSaving)}/month you put into other savings.`
}

/**
 * Sub-copy for any "does this fixed monthly amount fit?" verdict — goal-date
 * saving, generic finance, and the vehicle flow's total monthly cost all
 * judge a committed £/month the same way: does it fit inside spare cash, and
 * how large is it as a share of take-home pay.
 */
export function commitmentFitSub({ contribution, spareCash, takeHome, regularSaving }: FitCopyInput): string {
  if (!fitsWithin(contribution, spareCash)) {
    // To the penny, as the "Close the gap" panel reads it, so the two name the same figure (#443).
    const shortfall = shortfallOf(contribution, spareCash)
    return `${fmt(contribution)}/month is ${fmtAtLeastOnePound(shortfall)} more than your spare cash.${pauseSavingHint(shortfall, regularSaving)}`
  }
  const { band, shareOfTakeHome } = fitReading({ contribution, spareCash, takeHome })
  const opening = `${fmt(contribution)}/month is ${Math.round(shareOfTakeHome * 100)}% of your take-home pay`
  switch (band) {
    case 'comfortable':
      return `${opening} — it fits comfortably within your ${fmt(spareCash)} spare cash.`
    case 'chunk':
      return `${opening} — a good chunk of your ${fmt(spareCash)} spare cash, but it fits.`
    case 'tight':
      return `${opening} — it fits within your ${fmt(spareCash)} spare cash, but it's tight.`
  }
}

/** The CopyContext-shaped adapter the standard result kinds use. */
function fitsVerdictSub(c: CopyContext): string {
  return commitmentFitSub(c)
}

export function resultCopy(kind: ResultKind, c: CopyContext): ResultCopy {
  // Savings that already cover the price leave nothing to save or borrow, so
  // no saving plan, goal-date amount or finance quote applies: every
  // non-emergency kind answers the same way. The emergency fund keeps its own
  // cushion wording for this case inside emergencyCopy.
  if (kind !== 'emergency' && c.target === 0) return alreadyCoveredCopy(c)
  switch (kind) {
    case 'emergency':
      return emergencyCopy(c)
    case 'goal':
      return goalCopy(c)
    case 'finance':
      return financeCopy(c)
    case 'duration':
      return durationCopy(c)
  }
}

/** The sentence that closes any already-covered result: there is no monthly commitment to judge. */
const NOTHING_LEFT_SUB = "There's nothing left to save or borrow, so it needs nothing from your monthly budget."

/**
 * Savings meet or beat the price (#343). Without this, the duration flow said
 * "You can afford it now" and then "Saving £200/month…", and the goal-date
 * and finance flows quoted "£0/mo" with copy about saving or financing £0.
 */
function alreadyCoveredCopy(c: CopyContext): ResultCopy {
  return {
    isAffordable: true,
    headline: 'You can afford it now',
    subheadline: `You've already saved ${fmt(c.savings)} — enough to cover the ${fmt(c.grossTarget)} price.`,
    verdictSub: NOTHING_LEFT_SUB,
    verdictText: withinReachVerdict(true),
    resultEyebrow: 'Already within reach',
  }
}

/** Emergency fund: build a cushion of essential spending, kept in easy-access savings. */
function emergencyCopy(c: CopyContext): ResultCopy {
  let headline = ''
  let subheadline = ''
  if (c.isFeasible) {
    if (c.target === 0) {
      headline = "You're already covered"
      subheadline = `You've already set aside your ${c.coverMonths}-month cushion (${fmt(c.grossTarget)}). Keep it in an easy-access savings account.`
    } else if (c.isGoal) {
      headline = `${fmt(c.contribution)}/mo`
      subheadline = `To reach your ${c.coverMonths}-month cushion (${fmt(c.grossTarget)}) by ${addMonths(c.months)}, save this much each month — best kept in an easy-access savings account.`
    } else {
      headline = durationHeadline(c.months)
      subheadline = `Saving ${fmt(c.contribution)}/month, you'll have your ${c.coverMonths}-month cushion (${fmt(c.grossTarget)}) by then — best kept in an easy-access savings account.`
    }
  }

  let isAffordable: boolean
  let verdictSub: string
  if (c.target === 0) {
    // Already covered: neither the goal-date band nor "Saving £X/month…"
    // applies when nothing is left to put aside.
    isAffordable = true
    verdictSub = "There's nothing left to put aside — your cushion is already in place."
  } else if (c.isGoal) {
    // Goal-date path: the date is fixed, so affordability is whether the
    // required monthly saving fits the user's spare cash — exactly the
    // question `commitmentFitSub` answers for goal-date saving and finance.
    // So this path reads the band the same way (share of take-home pay,
    // floored by share of spare cash) and only the sentences differ, keeping
    // the fund's cushion-and-milestone voice.
    isAffordable = c.fits
    if (c.fits) {
      verdictSub = cushionFitSub(c)
    } else {
      const shortfall = shortfallOf(c.contribution, c.spareCash)
      // The pause hint was deliberately kept off this flow when it was
      // introduced: "pause your saving in order to build a savings cushion"
      // reads as self-contradictory. It belongs here after all, because on
      // this goal alone the field cannot mean cushion money — the Budget step
      // asks for saving "that isn't going into this cushion", i.e. other pots
      // and investments — so pausing it moves money towards the cushion
      // rather than away from it. The wording says "other savings" so the
      // sentence can only be read that way, and the later-date route is
      // offered first: it keeps the other saving intact.
      verdictSub = `${fmt(c.contribution)}/month to hit ${addMonths(c.months)} is ${fmtAtLeastOnePound(shortfall)} more than your spare cash — a later date needs less each month.${pauseOtherSavingHint(shortfall, c.regularSaving)}`
    }
  } else {
    isAffordable = c.isFeasible && c.months <= AFFORDABILITY_MONTHS_CAP
    verdictSub = hasNothingToSaveFrom(c)
      ? // The fund's voice, and the cushion kept as something to aim at
        // rather than something to set aside out of money that isn't there.
        `${noSpareCashCause(c.outgoingsShortfall)} ${cushionTargetOnceThereIs(c)}`
      : !c.isFeasible || c.months > AFFORDABILITY_MONTHS_CAP
        ? slowCushionSub(c)
        : `Saving ${fmt(c.contribution)}/month, you'll have your cushion by ${addMonths(c.months)}.`
  }

  return {
    isAffordable,
    headline,
    subheadline,
    verdictSub,
    verdictText: isAffordable ? 'Yes — you can build this.' : c.isGoal ? 'Not by that date.' : 'This one will take time.',
    resultEyebrow: c.isGoal ? 'Monthly saving needed' : 'Time to build your fund',
  }
}

/**
 * Whole months of essential spending the money already set aside covers.
 *
 * Worked in pence, so savings that exactly match a number of months land on
 * it: £3,000.30 against £1,000.10 a month is 3 months, where dividing the
 * pound figures gives 2.9999999999999996 and would floor to 2.
 */
function monthsAlreadyCovered(savings: number, essentialSpend: number): number {
  return Math.floor(Math.round(savings * 100) / Math.round(essentialSpend * 100))
}

/**
 * The emergency fund's next milestone: the first whole month of cover the
 * user doesn't have yet. `null` when that would be the whole fund or more —
 * a 1-month fund, or savings already within a month of the goal — because a
 * milestone that is the goal itself is no milestone at all (#357).
 */
function nextCushionMilestone(c: CopyContext): number | null {
  const months = monthsAlreadyCovered(c.savings, c.essentialSpend) + 1
  return months < c.coverMonths ? months : null
}

/**
 * What to aim for once an over-committed budget frees up some spare cash
 * (#356), held to the same milestone rule as `slowCushionSub` (#357): the
 * next whole month of cover the user doesn't have yet, or the whole fund when
 * that is the only step left, so a 1-month fund is never offered a "1-month
 * first target" and months already set aside are never offered again.
 */
function cushionTargetOnceThereIs(c: CopyContext): string {
  const milestone = nextCushionMilestone(c)
  if (milestone === null) return `Your ${c.coverMonths}-month cushion of ${fmt(c.grossTarget)} is the target once there is.`
  if (milestone === 1) return `A 1-month cushion of ${fmt(c.essentialSpend)} is the first target once there is.`
  return `Topping up to a ${milestone}-month cushion of ${fmt(milestone * c.essentialSpend)} is the next target once there is.`
}

/**
 * Sub-copy for a "how long?" emergency fund that is a long way off: over the
 * 60-month cap, or never reached at all. It offers the next whole month of
 * cover as a stepping stone — the first month when less than a month is set
 * aside, otherwise the next one up from what already is — and, where there
 * is no smaller step left, says plainly how to get there sooner.
 *
 * A milestone is quoted as the cushion's total, not the amount still to add,
 * so it reads the same way as the fund's own "your N-month cushion (£X)".
 */
function slowCushionSub(c: CopyContext): string {
  const milestone = nextCushionMilestone(c)
  if (milestone === null) {
    return c.isFeasible
      ? `At this rate your ${c.coverMonths}-month cushion is a way off — ${savingMoreEachMonth(c.rateMode)} gets you there sooner.`
      : `At this rate your ${c.coverMonths}-month cushion is out of reach — ${savingMoreEachMonth(c.rateMode)} is what gets you there.`
  }
  const amount = fmt(milestone * c.essentialSpend)
  if (milestone === 1) {
    return c.isFeasible
      ? `The full ${c.coverMonths}-month fund is a way off — start with a 1-month cushion of ${amount} as your first milestone.`
      : `Set aside whatever you can each month — even ${amount} (a 1-month cushion) is a solid first milestone.`
  }
  // "Topping up" because the figure is the cushion's total: someone with
  // £3,000 set aside is £1,000 from a £4,000 milestone, not £4,000 from it.
  return c.isFeasible
    ? `The full ${c.coverMonths}-month fund is a way off — topping up to a ${milestone}-month cushion of ${amount} is your next milestone.`
    : `Set aside whatever you can each month — even topping up to ${amount} (a ${milestone}-month cushion) is a solid next milestone.`
}

/**
 * The emergency fund's wording for a goal-date saving that fits: the cushion
 * and its date lead, then the same band reading every other flow quotes —
 * the share of take-home pay, and the spare cash it sits inside.
 */
function cushionFitSub(c: CopyContext): string {
  const { band, shareOfTakeHome } = fitReading(c)
  const opening = `${fmt(c.contribution)}/month reaches your cushion by ${addMonths(c.months)} — ${Math.round(shareOfTakeHome * 100)}% of your take-home pay`
  switch (band) {
    case 'comfortable':
      return `${opening}, comfortably within your ${fmt(c.spareCash)} spare cash.`
    case 'chunk':
      return `${opening}, a good chunk of your ${fmt(c.spareCash)} spare cash, but it fits.`
    case 'tight':
      return `${opening}, and it fits within your ${fmt(c.spareCash)} spare cash, but it's tight.`
  }
}

/**
 * Why there is nothing to save from, when committed outgoings have already
 * taken all of the take-home pay.
 *
 * Both infeasible paths — the standard duration flow and the emergency fund's
 * — used to answer this with advice the user cannot act on: "Increase how much
 * you save each month" when the slider is a percentage of £0, or "set aside
 * £1,200" to someone with nothing spare (#356). The budget is the thing to
 * act on, and nothing else on the result screen says so: the breakdown reads
 * "SPARE CASH £0" and the donut's centre reads 0%, neither of which names the
 * gap.
 *
 * `outgoingsShortfall` is the gap `spareCashOf` discards when it floors spare
 * cash, so an exact tie is distinguishable from an overshoot and gets its own
 * sentence rather than "£0 more than your take-home pay". An overshoot under
 * 50p still reads £1, as every other positive shortfall does (#335).
 */
function noSpareCashCause(outgoingsShortfall: number): string {
  return outgoingsShortfall > 0
    ? `Your outgoings are ${fmtAtLeastOnePound(outgoingsShortfall)}/month more than your take-home pay, so there's nothing left to save from. Trimming them, or a higher take-home, is the first step.`
    : "Your outgoings use all of your take-home pay, so there's nothing left to save from."
}

/**
 * Whether the plan is stuck because the budget leaves nothing, rather than
 * because the timeline is too long or nothing was typed in. Only `percent`
 * mode can reach it with a positive rate — a share of £0 is £0 — but it is
 * written from the result rather than the rate mode, so a £0 fixed amount on
 * an over-committed budget is answered by the budget too.
 *
 * Spare cash is judged to the penny: outgoings in pence that exactly match
 * take-home can leave a float remainder such as 2e-13, which is nothing to
 * save from all the same.
 */
function hasNothingToSaveFrom(c: CopyContext): boolean {
  return !c.isFeasible && Math.round(c.spareCash * 100) === 0
}

/** Saving up, "how long will it take?" — the share-of-spare-cash flow. */
function durationCopy(c: CopyContext): ResultCopy {
  // `fits` is the new third condition (#349). In percent mode it is always
  // true — a share of spare cash cannot exceed it — so this only bites on a
  // typed fixed amount, which the timeline alone said nothing about: saving
  // £5,000/month out of £2,000 spare cash reaches a £500 target quickly, and
  // the plan was called affordable on that basis alone.
  const isAffordable = c.isFeasible && c.months <= AFFORDABILITY_MONTHS_CAP && c.fits
  return {
    isAffordable,
    // A met target never reaches here (alreadyCoveredCopy answers it), so a
    // feasible plan always has at least one month to name. The timeline is
    // kept even when the saving doesn't fit, so the arithmetic stays visible.
    headline: c.isFeasible ? durationHeadline(c.months) : '',
    subheadline: c.isFeasible ? `Saving ${fmt(c.contribution)}/month, you'll reach ${fmt(c.grossTarget)} by then.` : '',
    verdictSub: hasNothingToSaveFrom(c)
      ? noSpareCashCause(c.outgoingsShortfall)
      : !c.isFeasible
        ? 'Increase how much you save each month, or lower the price.'
        : !c.fits
          ? // The shortfall is the more specific reason, so it is named ahead of
            // the 60-month cap, and in the shared wording goal-date saving,
            // finance and the vehicle flow already use for a commitment that
            // doesn't fit — including its pause-your-saving hint.
            fitsVerdictSub(c)
          : c.months > AFFORDABILITY_MONTHS_CAP
            ? `That's over ${Math.round(AFFORDABILITY_MONTHS_CAP / 12)} years — try ${savingMoreEachMonth(c.rateMode)}.`
            : `Saving ${fmt(c.contribution)}/month gets you there by ${addMonths(c.months)}.`,
    verdictText: withinReachVerdict(isAffordable),
    resultEyebrow: 'Time to save up',
  }
}

/** Saving up to a fixed date — the required monthly saving to hit the goal by then. */
function goalCopy(c: CopyContext): ResultCopy {
  return {
    isAffordable: c.fits,
    headline: `${fmt(c.contribution)}/mo`,
    subheadline: `To have ${fmt(c.grossTarget)} by ${addMonths(c.months)}, you'd need to save this much each month.`,
    verdictSub: fitsVerdictSub(c),
    verdictText: withinReachVerdict(c.fits),
    resultEyebrow: 'Monthly saving needed',
  }
}

/** Paying monthly — financing the amount over a term at an APR. */
function financeCopy(c: CopyContext): ResultCopy {
  return {
    isAffordable: c.fits,
    headline: `${fmt(c.contribution)}/mo`,
    subheadline: `Financing ${fmt(c.target)} at ${c.growth}% APR over ${monthsLabel(c.months)}.`,
    verdictSub: fitsVerdictSub(c),
    verdictText: withinReachVerdict(c.fits),
    resultEyebrow: 'Monthly payment plan',
  }
}
