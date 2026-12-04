interface ResultHeadlineProps {
  eyebrow: string
  /** The mode accent on a "Yes"; a neutral tone on a "No" (see the cards' colour notes). */
  eyebrowColor: string
  headline: string
  subheadline: string
}

/**
 * Ems of width each character of the headline takes: IBM Plex Mono advances
 * 0.6em a glyph, less the headline's -0.02em letter-spacing, so 0.58em — and
 * 0.6 leaves a little slack for a fallback monospace face, which can run
 * slightly wider (DejaVu Sans Mono is 0.602em).
 */
const EM_PER_CHAR = 0.6

/**
 * The longest stretch of the headline a line can't break inside, in
 * characters. Only an ordinary space is a break: the duration headline joins
 * its words with no-break spaces on purpose (see `durationHeadline`), and a
 * figure like "£20,833/mo" has no break in it at all. At least 1, so an empty
 * headline can't divide by zero.
 */
function longestUnbreakableRun(headline: string): number {
  return Math.max(1, ...headline.split(' ').map((run) => Array.from(run).length))
}

/**
 * The headline's font size: the 42px design size (fluid on a phone, see
 * `--fs-result-headline`), or less if that is what it takes for the longest
 * unbreakable run to fit the card's width (#361).
 *
 * `100cqi` is the width of the wrapper this component makes a size container,
 * so `100cqi / (run × EM_PER_CHAR)` is the largest size at which the run fits
 * on one line. Figures are the reason: at 320px "£20,833/mo" ran 30px out of
 * its card, and a price can be as large as £1,000,000,000 (`MONEY_MAX`), whose
 * "£1,000,000,000/mo" needs about half the design size to fit. Everyday
 * figures at desktop widths are well inside the 42px cap, so they render
 * exactly as before.
 */
function headlineFontSize(headline: string): string {
  const ems = Math.round(longestUnbreakableRun(headline) * EM_PER_CHAR * 100) / 100
  return `min(var(--fs-result-headline), calc(100cqi / ${ems}))`
}

/**
 * The result card's header: uppercase eyebrow, big mono headline, and explanatory sub-line. Shared by the standard and vehicle cards.
 *
 * The wrapper is a size container (`containerType: 'inline-size'`) so the
 * headline can size itself against the card's width — see `headlineFontSize`.
 */
export function ResultHeadline({ eyebrow, eyebrowColor, headline, subheadline }: ResultHeadlineProps) {
  return (
    <div style={{ containerType: 'inline-size' }}>
      <div
        style={{
          fontSize: 'var(--fs-label)',
          fontWeight: 800,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          color: eyebrowColor,
          marginBottom: 8,
        }}
      >
        {eyebrow}
      </div>
      {/*
       * An h2, not an h1: the result is the last step of the calculator page,
       * whose single h1 is the goal picker's question. This is still the
       * component's only heading — promoting the eyebrow or sub-line would
       * split one result into several headings.
       */}
      <h2
        className="mono"
        style={{
          fontSize: headlineFontSize(headline),
          lineHeight: 1.08,
          fontWeight: 800,
          letterSpacing: '-0.02em',
          margin: '0 0 6px',
          fontVariantNumeric: 'tabular-nums',
          color: 'var(--text-primary)',
        }}
      >
        {headline}
      </h2>
      <p style={{ fontSize: 'var(--fs-body)', color: 'var(--text-secondary)', margin: '0 0 16px', maxWidth: '54ch', fontWeight: 500 }}>
        {subheadline}
      </p>
    </div>
  )
}
