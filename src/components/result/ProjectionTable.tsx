import { fmt } from '../../lib/calculations'
import type { Projection } from '../../lib/projection'
import { useOverflow } from '../../hooks/useOverflow'
import { scrollerRegionProps } from '../../lib/scrollerRegion'

// The month-by-month projection as a plain table — an exact read-off the chart
// can only approximate, and the accessible/no-hover fallback for the same
// series. Scrolls within a fixed height so a long plan doesn't push the rest
// of the result card down.

interface ProjectionTableProps {
  projection: Projection
}

/** What a screen reader calls the scroller, once it scrolls and so becomes a tab stop. */
const PROJECTION_SCROLLER_NAME = 'Month-by-month projection'

/**
 * Every cell's padding. The side padding is a custom property that only a
 * phone defines (index.css, the 600px breakpoint), so desktop keeps its 10px
 * as the fallback and can't drift (#397).
 */
const cellStyle = {
  padding: '5px var(--projection-cell-padding-x, 10px)',
  fontSize: 'var(--fs-label-sm)',
  whiteSpace: 'nowrap',
} as const

/**
 * Column headings may wrap at a space, which only "% of goal" has: on a phone
 * it takes two lines rather than a column as wide as its heading. Every
 * heading fits on one line at desktop widths, so nothing changes there.
 */
const headStyle = {
  ...cellStyle,
  whiteSpace: 'normal',
  verticalAlign: 'bottom',
  position: 'sticky',
  top: 0,
  background: 'var(--bg-dark-2)',
  fontSize: 'var(--fs-rail-label)',
  fontWeight: 800,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: 'var(--text-tertiary)',
  textAlign: 'right',
} as const

/**
 * The projection as a scrollable month/date/balance/% table.
 *
 * On a phone all four columns fit the card (#397). At 320–430px the "% of
 * goal" column used to sit wholly or partly out of view, with nothing to say
 * the table scrolled sideways. Three things make the room: the date is
 * abbreviated ("Dec 2026", the full month in its `abbr` title) and may wrap
 * between month and year, the cells' side padding halves, and the "% of goal"
 * heading may wrap. A figure so
 * large it still can't fit — the price can run to £1,000,000,000 — scrolls
 * sideways instead.
 *
 * The scroller also scrolls down, since it is held to a fixed height. While it
 * scrolls either way it is a named region in the tab order, as the docs'
 * tables are (#314), so a keyboard user can reach it and scroll it with the
 * arrow keys — Safari and older Chromium won't focus a scroller otherwise. A
 * short plan that fits gets no tab stop.
 */
export function ProjectionTable({ projection }: ProjectionTableProps) {
  const { points, target, kind } = projection
  const valueHeading = kind === 'save' ? 'Saved' : 'Repaid'
  const [scrollerRef, overflowing] = useOverflow<HTMLDivElement>('both')

  return (
    <div
      ref={scrollerRef}
      className="projection-scroller"
      {...scrollerRegionProps(overflowing, PROJECTION_SCROLLER_NAME)}
      style={{ maxHeight: 208, overflow: 'auto', borderRadius: 'var(--radius-glass-sm)', border: '1px solid var(--divider)' }}
    >
      <table
        className="mono"
        style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary)' }}
      >
        <thead>
          <tr>
            <th scope="col" style={{ ...headStyle, textAlign: 'left' }}>
              Month
            </th>
            <th scope="col" style={{ ...headStyle, textAlign: 'left' }}>
              Date
            </th>
            <th scope="col" style={headStyle}>
              {valueHeading}
            </th>
            <th scope="col" style={headStyle}>
              % of goal
            </th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.month} style={{ borderTop: '1px solid var(--divider)' }}>
              <th scope="row" style={{ ...cellStyle, textAlign: 'left', fontWeight: 600, color: 'var(--text-secondary)' }}>
                {p.month === 0 ? 'Now' : p.month}
              </th>
              {/* The one body cell that may wrap, between month and year, and
                  only when the column has to give way on a phone. */}
              <td style={{ ...cellStyle, whiteSpace: 'normal', textAlign: 'left', color: 'var(--text-secondary)' }}>
                <abbr title={p.dateLabel} style={{ textDecoration: 'none' }}>
                  {p.shortDateLabel}
                </abbr>
              </td>
              <td style={{ ...cellStyle, textAlign: 'right' }}>{fmt(p.value)}</td>
              {/* Purely defensive: every projection reaching this table has a
                  target above 0 — derive.ts only projects when `target > 0`,
                  and vehicle.ts only when the finance principal (the finance
                  projection's target) is above 0. So the `: 0` arm is
                  unreachable in production — ProjectionTable.test.tsx renders
                  a 0 target directly to pin it down. */}
              <td style={{ ...cellStyle, textAlign: 'right', color: 'var(--text-secondary)' }}>
                {target > 0 ? Math.round((p.value / target) * 100) : 0}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
