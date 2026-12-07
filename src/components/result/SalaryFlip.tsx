import { fmt } from '../../lib/calculations'
import { fmtAtLeastOnePound } from '../../lib/resultCopy'
import { MIN_KEPT_TO_QUOTE, salaryFlip, type CurrentPay } from '../../lib/reverse'
import type { TakeHomePlateau } from '../../lib/salary'
import { NO_DEDUCTIONS, type PayProfile } from '../../lib/deductions'
import { describePayProfile } from '../../lib/payProfile'
import { CURRENT_TAX_YEAR, type TaxYear } from '../../lib/taxYears'
import { BreakdownBox } from '../BreakdownBox'
import { BreakdownRow } from '../BreakdownRow'
import { TotalRow } from '../TotalRow'
import { TextLink } from '../TextLink'

// The reverse "what would I need to earn?" panel. The forward tool answers "at
// your income, can you afford it?"; this flips it to "for this, what salary
// would it take?" — the genuinely shareable output ("you'd need a £58k salary
// for this car"). Reads the plan's required take-home (computed per-mode
// upstream) and inverts UK income tax + NI to a gross salary.
//
// The user's own salary is shown as typed in salary mode, and estimated from
// their take-home otherwise. When more than one salary gives that take-home,
// the estimate is left out rather than guessed: the panel still says whether
// the plan fits, because that compares take-home, but not what they earn or
// the pay rise in between.
//
// Where take-home stops rising with pay, which today's tables never do but a
// large relief-at-source pension in the taper band would, the panel explains
// what that does to the figures. Every such note says "on your payslip": the
// figures are right for this month's budget, and nothing here may suggest
// anyone ends the year worse off for earning more.

interface SalaryFlipProps {
  /** Monthly take-home the plan needs to be affordable. */
  requiredTakeHomeMonthly: number
  /** The user's pay now, as the Budget step captured it — see `currentPayOf`. */
  current: CurrentPay
  /** Accent used for the flipped salary figure — the mode accent on a "Yes", a neutral tone on a "No". */
  accentColor: string
  /** The tax year to work in. Defaults to the current one; a parameter so a test can render a take-home that more than one salary gives. */
  year?: TaxYear
  /** The student loan and pension from "About your pay". Both the salary needed and the user's own are worked out under it. */
  profile?: PayProfile
}

/** Rounds a gross salary to the nearest £100 — a "you'd need about £X" figure shouldn't imply pound-precision. */
function roundSalary(n: number): number {
  return Math.round(n / 100) * 100
}

/** What the panel says under the headline, and in its closing breakdown row. */
interface FlipWording {
  subheadline: string
  /** The user's salary row, or `null` when there's no single salary to show. */
  currentRow: { label: string; value: string } | null
  totalLabel: string
  totalValue: string
  /** Set when a salary below the user's own takes home enough on the payslip while theirs doesn't. */
  lowerSalaryNote: string | null
}

/** The total row's value when the user's pay covers the plan with nothing worth quoting to spare. */
const JUST = 'only just'

/** The take-home row and sentence for a flip with no single current salary to compare. */
function takeHomeOnlyWording(flip: ReturnType<typeof salaryFlip>, requiredGross: string): FlipWording {
  if (flip.alreadyEnough) {
    // What's left over is rounded like every other figure; a margin under 50p
    // rounds away and is treated as none, rather than quoted as "£0 to spare".
    const spare = Math.round(-flip.takeHomeMonthlyGap)
    return {
      subheadline: `You already take home ${spare > 0 ? '' : 'just '}enough — this needs about ${requiredGross} a year.`,
      currentRow: null,
      totalLabel: 'YOU CAN COVER IT',
      totalValue: spare > 0 ? `${fmt(spare)}/mo to spare` : JUST,
      lowerSalaryNote: null,
    }
  }
  const shortfall = fmtAtLeastOnePound(flip.takeHomeMonthlyGap)
  return {
    subheadline: `This needs about ${requiredGross} a year — about ${shortfall}/month more take-home than you have now.`,
    currentRow: null,
    totalLabel: 'MORE TAKE-HOME NEEDED',
    totalValue: `${shortfall}/mo`,
    lowerSalaryNote: null,
  }
}

/**
 * The panel's wording for a flip. Three cases: a salary the user typed (shown
 * exactly), a salary estimated from their take-home (rounded, and marked as an
 * estimate), and a take-home no single salary explains (no salary shown, and
 * the gap given in take-home instead).
 *
 * The pay rise (or the margin to spare) is worked out from the salaries as
 * they are displayed, never rounded on its own, so the rows always subtract
 * (#358): the salary the user would land on, rounded to £100, minus their own
 * salary as shown — rounded to £100 when it's an estimate, to the pound when
 * they typed it. Rounding the raw gap separately once showed £28,800 against
 * £28,400 as "£300". The salary landed on is the salary needed, except where
 * take-home dips and the lower-salary note quotes the next one up instead.
 *
 * A gap that the rounding swallows is never quoted as £0 (#358, after #335):
 * a pay rise that rounds to nothing reads "under £100", and a margin to spare
 * that rounds to nothing reads "only just". The monthly take-home shortfall,
 * which the verdict has already found is above zero, reads at least £1.
 */
function wordingFor(flip: ReturnType<typeof salaryFlip>, current: CurrentPay): FlipWording {
  const requiredGross = fmt(roundSalary(flip.requiredGross))
  if (flip.currentGross === null || flip.grossGap === null) return takeHomeOnlyWording(flip, requiredGross)

  const typed = current.kind === 'salary'
  const shownCurrent = typed ? Math.round(flip.currentGross) : roundSalary(flip.currentGross)
  const shownLanding = roundSalary(flip.currentGross + flip.grossGap)
  const currentGross = fmt(shownCurrent)
  const yourSalary = typed ? `your ${currentGross} salary` : `your estimated ${currentGross}`
  // Only possible where take-home dips: the lowest salary that takes home
  // enough sits below the user's, yet their own take-home falls short.
  const reachedBelow = !flip.alreadyEnough && flip.requiredGross < flip.currentGross
  const lowerSalaryNote = reachedBelow
    ? `On your payslip, a salary of about ${requiredGross} also takes home enough, but from ${yourSalary} the next salary that does is about ${fmt(shownLanding)}.`
    : null
  const currentRow = { label: typed ? 'YOUR SALARY' : 'YOUR SALARY (EST.)', value: `${currentGross}/yr` }

  if (flip.alreadyEnough) {
    const spare = shownCurrent - shownLanding
    return {
      subheadline: `You already earn ${spare > 0 ? '' : 'just '}enough — this needs about ${requiredGross} a year, and you're on ${typed ? '' : 'roughly '}${currentGross}.`,
      currentRow,
      totalLabel: 'YOU CAN COVER IT',
      totalValue: spare > 0 ? `${fmt(spare)} to spare` : JUST,
      lowerSalaryNote,
    }
  }

  const rise = shownLanding - shownCurrent
  const takeHomeGap = fmtAtLeastOnePound(flip.takeHomeMonthlyGap)
  return {
    subheadline:
      rise > 0
        ? `That's roughly a ${fmt(rise)} pay rise on ${yourSalary} — about ${takeHomeGap}/month more take-home.`
        : `That's within £100 of ${yourSalary} — a very small pay rise would cover it, about ${takeHomeGap}/month more take-home.`,
    currentRow,
    totalLabel: 'PAY RISE NEEDED',
    totalValue: rise > 0 ? `${fmt(rise)}/yr` : 'under £100/yr',
    lowerSalaryNote,
  }
}

/** The note for a stretch of pay below the salary needed that takes home no more than its start does. */
function plateauNote(plateau: TakeHomePlateau, requiredGross: number): string {
  const peak = fmt(roundSalary(plateau.from))
  return `On your payslip, pay between about ${peak} and ${fmt(roundSalary(plateau.to))} takes home no more than ${peak} does, so the first salary past that stretch to take home enough is about ${fmt(roundSalary(requiredGross))}.`
}

/** The "flip it" salary panel shown under the result breakdown. */
export function SalaryFlip({
  requiredTakeHomeMonthly,
  current,
  accentColor,
  year = CURRENT_TAX_YEAR,
  profile = NO_DEDUCTIONS,
}: SalaryFlipProps) {
  const flip = salaryFlip(requiredTakeHomeMonthly, current, year, profile)
  const requiredGross = roundSalary(flip.requiredGross)
  const { subheadline, currentRow, totalLabel, totalValue, lowerSalaryNote } = wordingFor(flip, current)

  const medianLine =
    flip.vsMedian === 'about'
      ? `Around the UK median full-time salary of ${fmt(flip.medianFullTimeSalary)}.`
      : `That's ${flip.vsMedian} the UK median full-time salary of ${fmt(flip.medianFullTimeSalary)}.`

  return (
    <div style={{ background: 'var(--tile-bg)', borderRadius: 'var(--radius-glass-sm)', padding: '14px 15px 12px', marginBottom: 12 }}>
      <div
        style={{
          fontSize: 'var(--fs-label)',
          fontWeight: 800,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          color: 'var(--text-secondary-dim)',
          marginBottom: 8,
        }}
      >
        Flip it — what salary would this take?
      </div>

      <div
        className="mono"
        style={{
          fontSize: 'var(--fs-input-md)',
          fontWeight: 800,
          letterSpacing: '-0.01em',
          fontVariantNumeric: 'tabular-nums',
          color: accentColor,
          marginBottom: 4,
        }}
      >
        {fmt(requiredGross)}/yr
      </div>
      <p style={{ fontSize: 'var(--fs-body)', color: 'var(--text-secondary)', margin: '0 0 12px', fontWeight: 500 }}>{subheadline}</p>

      <BreakdownBox label="Salary breakdown">
        <BreakdownRow label="TAKE-HOME NEEDED" value={`${fmt(Math.round(requiredTakeHomeMonthly))}/mo`} kind="figure" />
        <BreakdownRow label="SALARY NEEDED" value={`${fmt(requiredGross)}/yr`} kind="figure" />
        {currentRow && <BreakdownRow label={currentRow.label} value={currentRow.value} kind="figure" />}
        <TotalRow label={totalLabel} value={totalValue} kind="text" />
      </BreakdownBox>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
          fontSize: 'var(--fs-helper)',
          color: 'var(--text-tertiary)',
          fontWeight: 600,
          lineHeight: 1.45,
        }}
      >
        <span>{medianLine}</span>
        {currentRow === null && (
          <span>
            More than one salary gives the take-home you entered, so we can&rsquo;t estimate yours. Switch to &ldquo;Annual salary&rdquo; on
            the Budget step to compare.
          </span>
        )}
        {lowerSalaryNote && <span>{lowerSalaryNote}</span>}
        {flip.payslipPlateau && <span>{plateauNote(flip.payslipPlateau, flip.requiredGross)}</span>}
        {flip.inTaperBand && (
          <span>
            This lands in the £100k “tax trap”, where the personal allowance tapers away —{' '}
            {flip.salaryPerTakeHome === null
              ? `on your payslip you keep less than ${Math.round(MIN_KEPT_TO_QUOTE * 100)}p of each extra £1 of salary here.`
              : `every extra £1 of take-home here needs about £${flip.salaryPerTakeHome.toFixed(2)} of salary.`}
          </span>
        )}
        <span style={{ color: 'var(--text-tertiary-dim)' }}>
          Estimate for England, Wales &amp; NI, {year.label} — single PAYE salary, {describePayProfile(profile)}.
        </span>
        {/* Bold like the rest of this block, whose weight it inherits. */}
        <span>
          <TextLink href="/methodology/salary/" newTab>
            See how this is worked out →
          </TextLink>
        </span>
      </div>
    </div>
  )
}
