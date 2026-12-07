import type { CSSProperties } from 'react'

/**
 * What a row's value is, and so how it is laid out (#331).
 *
 * - `'figure'`: an amount, a term or a rate — `£2,195.69`, `−£137.53`,
 *   `48 months`, `9.9%`. Held to one line and never shrunk.
 * - `'text'`: free text that can be as long as whatever the user typed — the
 *   standard card's GOAL and the vehicle card's CAR (`<name> — £<price>`),
 *   and SalaryFlip's bottom line (`£1,200 to spare`). Wraps.
 *
 * Required at every call site, rather than a `wrapValue` flag that defaults to
 * one line: with a default, a new free-text row whose author forgot the flag
 * sat on one line and ran out of the card, and nothing caught it before the
 * e2e sweep happened to reach it (a GOAL value measured 174px past the box at
 * 320px, #301). Required, `tsc -b` stops a row that hasn't chosen.
 *
 * A required prop rather than two components (`BreakdownRow` and a
 * `BreakdownTextRow`): with two, the plain name would still be the default
 * anyone reached for, which is the trap this closes.
 */
export type BreakdownValueKind = 'figure' | 'text'

interface BreakdownRowProps {
  label: string
  value: string
  /** Whether the value is a figure (one line) or free text (wraps). See `BreakdownValueKind`. */
  kind: BreakdownValueKind
  /** The box's emphasised bottom line, set off by a rule above it. TotalRow sets this. */
  total?: boolean
}

/**
 * Gap between a row's label and its amount. Enough to read the two as separate
 * columns at 320px, where the longest labels (`NATIONAL INSURANCE`,
 * `POSTGRADUATE LOAN`) leave the least room. Deliberately a literal: the
 * design has no spacing scale, and the sibling values here (`paddingTop: 9`,
 * BreakdownBox's `gap: 6`) are literals too.
 */
const LABEL_VALUE_GAP = 12

/**
 * The narrowest a free-text value may be and still sit beside its label. Below
 * this it drops onto a line of its own under the label instead (see the
 * component note). 10ch is ten characters of the box's mono face — room for
 * "£1,200/mo" — which keeps GOAL and CAR beside their values on a 320px phone
 * while SalaryFlip's long bottom-line labels hand theirs a full line.
 */
const TEXT_VALUE_MIN_BESIDE = '10ch'

/** Space between a label and a free-text value that has dropped below it. Tighter than the column gap, so the two still read as one row. */
const TEXT_VALUE_ROW_GAP = 2

/** The row's two spans, per kind. The label is first, the value second. */
const SPAN_STYLES: Record<BreakdownValueKind, { label: CSSProperties; value: CSSProperties }> = {
  figure: {
    label: { minWidth: 0 },
    value: { flexShrink: 0, whiteSpace: 'nowrap' },
  },
  text: {
    label: { minWidth: 'min-content' },
    value: { flex: `1 1 ${TEXT_VALUE_MIN_BESIDE}`, minWidth: 0, overflowWrap: 'anywhere' },
  },
}

/**
 * One label/value line in a mono breakdown box: a result card's, or the Budget
 * step's payslip. Every call site says what its value is with `kind`.
 *
 * A **figure** row sizes its two spans asymmetrically on purpose (#297). With
 * a plain `space-between` and no `gap`, the label and the amount squeezed each
 * other at a 320px viewport — the width WCAG 1.4.10 Reflow is tested at — so
 * they ran together with no space (`POSTGRADUATE-£61.00`) and the amount
 * overflowed the box rather than the label wrapping. So:
 *
 * - the label may shrink and wrap (`minWidth: 0`), taking two lines if it must;
 * - the amount never shrinks or wraps (`flexShrink: 0`, `whiteSpace: 'nowrap'`),
 *   because a figure broken across lines or clipped is worse than a wrapped
 *   word — the payslip exists to be checked against a real one to the penny;
 * - `alignItems: 'baseline'` keeps a wrapped two-line label's first line on the
 *   same baseline as its amount.
 *
 * A **text** row turns that round, because its value is the long, open-ended
 * part (#355):
 *
 * - the label must not shrink below its longest word (`minWidth:
 *   'min-content'`). With `minWidth: 0` a long value squashed `GOAL` (30px) to
 *   11–16px, so the label's text ran out of its span, across the gap and into
 *   the value: `GOALDining table and six chairs`. `min-content` rather than
 *   `flexShrink: 0`, so a label wider than the whole box can still wrap at a
 *   space rather than overflow it;
 * - the value wraps, and may break inside a token with no break opportunity —
 *   a pasted product URL, a long unspaced name — with `overflowWrap:
 *   'anywhere'`. Without it the URL ran past the box by 94px at 320px and the
 *   card's `overflow: hidden` cut it off. `anywhere` rather than
 *   `break-word`, because only `anywhere` also lowers the value's min-content
 *   width, which is what a flex item is sized against;
 * - the row wraps (`flexWrap: 'wrap'`), and the value asks for at least
 *   `TEXT_VALUE_MIN_BESIDE` beside the label. When there is less than that —
 *   SalaryFlip's `MORE TAKE-HOME NEEDED` and `YOU CAN COVER IT` on a phone —
 *   the value drops onto its own line under the label, right-aligned, rather
 *   than being squeezed into a column a few characters wide. Where there is
 *   room, as for GOAL and CAR at every width, it stays beside the label and
 *   grows to fill the row, so it looks exactly as it did.
 */
export function BreakdownRow({ label, value, kind, total = false }: BreakdownRowProps) {
  const spans = SPAN_STYLES[kind]
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: LABEL_VALUE_GAP,
        ...(kind === 'text' && { flexWrap: 'wrap', rowGap: TEXT_VALUE_ROW_GAP }),
        ...(total && { paddingTop: 9, borderTop: '1px solid var(--tile-border-neutral)' }),
      }}
    >
      <span style={{ color: 'var(--text-secondary-dim)', ...spans.label }}>{label}</span>
      <span style={{ color: 'var(--text-primary)', textAlign: 'right', ...spans.value }}>{value}</span>
    </div>
  )
}
