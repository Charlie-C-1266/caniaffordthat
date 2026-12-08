import { useId, type ReactNode } from 'react'
import { salaryFlip, type CurrentPay } from '../../lib/reverse'
import { NO_DEDUCTIONS, type PayProfile } from '../../lib/deductions'
import { describePayProfile } from '../../lib/payProfile'
import { CURRENT_TAX_YEAR, type TaxYear } from '../../lib/taxYears'
import type { SpareCashGap } from '../../lib/gap'
import { earnItWording, freeItUpLine, gapFigure, medianLine, plateauNote, taperNote, yardstickLine } from '../../lib/gapCopy'
import { TextLink } from '../TextLink'

// The "Close the gap" panel (#443), shown under the result breakdown only
// when a plan is judged "No" and more spare cash would change that. It leads
// with the extra spare cash a month that would do it, says what that's
// measured against, then gives the two ways to find it: free it up from the
// budget, or earn it, as a pay rise after tax, NI and any student loan or
// pension.
//
// It replaced the salary-led "Flip it" panel, which implied a pay rise was
// the only answer and, in share-of-spare-cash plans, measured against a
// yardstick the user couldn't see. The wording lives in lib/gapCopy.ts and
// the figures in lib/gap.ts and lib/reverse.ts: this component only lays
// them out.

interface CloseTheGapProps {
  gap: SpareCashGap
  /** The user's pay now, as the Budget step captured it — see `currentPayOf`. */
  current: CurrentPay
  /** Accent for the headline figure: the neutral tone a "No" gets. */
  accentColor: string
  /** The tax year to work in. Defaults to the current one; a parameter so a test can render a take-home that more than one salary gives. */
  year?: TaxYear
  /** The student loan and pension from "About your pay". The pay rise is worked out under it. */
  profile?: PayProfile
}

/** The small uppercase label every block in the panel opens with. */
function Label({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <div
      id={id}
      style={{
        fontSize: 'var(--fs-label)',
        fontWeight: 800,
        letterSpacing: '0.04em',
        textTransform: 'uppercase',
        color: 'var(--text-secondary-dim)',
        marginBottom: 4,
      }}
    >
      {children}
    </div>
  )
}

/** One way to close the gap: its label, and the sentence that says how. */
function Route({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div data-testid={testId} style={{ marginBottom: 10 }}>
      <Label>{label}</Label>
      <p style={{ fontSize: 'var(--fs-body)', color: 'var(--text-secondary)', margin: 0, fontWeight: 500, overflowWrap: 'anywhere' }}>
        {children}
      </p>
    </div>
  )
}

/** The "Close the gap" panel shown under the result breakdown of a plan with a gap. */
export function CloseTheGap({ gap, current, accentColor, year = CURRENT_TAX_YEAR, profile = NO_DEDUCTIONS }: CloseTheGapProps) {
  const flip = salaryFlip(gap.requiredTakeHomeMonthly, current, year, profile)
  const earnIt = earnItWording(flip, current, profile)
  const labelId = useId()

  return (
    <section
      aria-labelledby={labelId}
      data-testid="close-the-gap"
      style={{
        background: 'var(--tile-bg)',
        borderRadius: 'var(--radius-glass-sm)',
        padding: '14px 15px 12px',
        marginBottom: 12,
        overflowWrap: 'anywhere',
      }}
    >
      <Label id={labelId}>Close the gap</Label>

      <p
        data-testid="close-the-gap-headline"
        style={{ margin: '0 0 4px', fontSize: 'var(--fs-body)', color: 'var(--text-secondary)', fontWeight: 600 }}
      >
        <span
          className="mono"
          style={{
            fontSize: 'var(--fs-input-md)',
            fontWeight: 800,
            letterSpacing: '-0.01em',
            fontVariantNumeric: 'tabular-nums',
            color: accentColor,
            whiteSpace: 'nowrap',
          }}
        >
          {gapFigure(gap)}
        </span>{' '}
        more spare cash would do it.
      </p>
      <p style={{ fontSize: 'var(--fs-helper)', color: 'var(--text-tertiary)', margin: '0 0 12px', fontWeight: 600, lineHeight: 1.45 }}>
        {yardstickLine(gap)}
      </p>

      <Route label="Free it up" testId="close-the-gap-free">
        {freeItUpLine(gap)}
      </Route>
      <Route label="Or earn it" testId="close-the-gap-earn">
        {earnIt.sentence}
      </Route>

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
        <span>{medianLine(flip)}</span>
        {earnIt.lowerSalaryNote && <span>{earnIt.lowerSalaryNote}</span>}
        {flip.payslipPlateau && <span>{plateauNote(flip.payslipPlateau, flip.requiredGross)}</span>}
        {flip.inTaperBand && <span>{taperNote(flip.salaryPerTakeHome)}</span>}
        <span style={{ color: 'var(--text-tertiary-dim)' }}>
          Estimate for England, Wales &amp; NI, {year.label} — single PAYE salary, {describePayProfile(profile)}.
        </span>
        {/* Bold like the rest of this block, whose weight it inherits. */}
        <span>
          <TextLink href="/methodology/salary/" newTab>
            See how the pay rise is worked out →
          </TextLink>
        </span>
      </div>
    </section>
  )
}
