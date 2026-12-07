import { useId, type ReactNode } from 'react'

/**
 * How a box is named for assistive technology (#332). Exactly one of the two,
 * so `tsc` stops a box that has no name:
 *
 * - `heading`: shown above the rows, and the box is named by it
 *   (`aria-labelledby`) — the vehicle card's "Monthly costs" and "The deal",
 *   the payslip's "Each month";
 * - `label`: for a box with no visible heading — the standard card's single
 *   box, SalaryFlip's — a name read out but not shown (`aria-label`).
 */
type BreakdownBoxName = { heading: string; label?: never } | { label: string; heading?: never }

/**
 * The mono breakdown box on a result card, and on the Budget step's payslip.
 * The optional heading distinguishes boxes when a card has more than one (the
 * vehicle card's "Monthly costs" and "The deal"); the standard card's single
 * box goes without, and passes a `label` instead.
 *
 * The box is a named `group`, so a screen reader announces which set of
 * figures it is entering ("The deal, group") rather than a run of unlabelled
 * rows, and so tests can find a box by what it is called rather than by its
 * font class or its position on the page.
 */
export function BreakdownBox({ heading, label, children }: BreakdownBoxName & { children: ReactNode }) {
  const headingId = useId()
  const name = heading ? { 'aria-labelledby': headingId } : { 'aria-label': label }

  return (
    <div
      role="group"
      {...name}
      className="mono"
      style={{
        background: 'var(--tile-bg)',
        borderRadius: 'var(--radius-glass-sm)',
        padding: '14px 15px',
        marginBottom: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        fontSize: 'var(--fs-label-sm)',
        fontWeight: 600,
      }}
    >
      {heading && (
        <div
          id={headingId}
          style={{
            fontSize: 'var(--fs-rail-label)',
            fontWeight: 800,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: 'var(--text-tertiary)',
            marginBottom: 2,
          }}
        >
          {heading}
        </div>
      )}
      {children}
    </div>
  )
}
