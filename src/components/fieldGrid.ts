import type { CSSProperties } from 'react'

/**
 * The two-column grid the small money fields sit in: the Budget step's
 * outgoings and "money you're already putting away", and the emergency fund's
 * essentials on the Details step.
 *
 * `alignItems: 'end'` is the part that matters (#398). Without it every field
 * sat straight under however tall its own label was, so on a phone — where
 * labels wrap and desktop's don't — a pair of inputs side by side could be
 * about 17px out of line, each underline and £ figure at a different height.
 * Aligning the row to its bottom edge puts the inputs on one line whatever the
 * labels above them do.
 *
 * One exported style rather than three copies of the rule. The row gap stays
 * with each call site: the Budget grids use 16px and the essentials grid 14px,
 * and levelling them would move the desktop layout, which this change is not
 * meant to touch.
 */
export const FIELD_GRID_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  columnGap: 18,
  alignItems: 'end',
}
