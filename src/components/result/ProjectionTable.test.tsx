// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, within, act } from '@testing-library/react'
import { ProjectionTable } from './ProjectionTable'
import type { Projection, ProjectionPoint } from '../../lib/projection'
import { installResizeObserver, observedElementCount, resizeObserved } from '../../test/resizeObserver'

// The table is a pure read-off of the projection it's handed, so these tests
// build small Projection objects by hand rather than going through
// derive/vehicle — that keeps each case's value/target pair obvious, which is
// the whole point of the "% of goal" assertions below.

function point(month: number, value: number): ProjectionPoint {
  return month === 0
    ? { month, value, dateLabel: 'July 2026', shortDateLabel: 'Jul 2026' }
    : { month, value, dateLabel: `Month ${month} 2026`, shortDateLabel: `M${month} 2026` }
}

type BoxSize = { scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number }

/**
 * Gives every element the scroll and client sizes given, as a real browser
 * would report them (jsdom lays nothing out, so all four are 0). Returns the
 * function that puts the originals back.
 */
function stubBox(size: BoxSize): () => void {
  const names = Object.keys(size) as (keyof BoxSize)[]
  const originals = names.map((name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const)
  for (const name of names) Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => size[name] })

  return () => {
    for (const [name, descriptor] of originals) {
      if (descriptor === undefined) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
      else Object.defineProperty(HTMLElement.prototype, name, descriptor)
    }
  }
}

/** A long plan on a desktop: as wide as its box, and taller than its 208px. */
const SCROLLS_DOWN: BoxSize = { scrollWidth: 544, clientWidth: 544, scrollHeight: 467, clientHeight: 206 }
/** A huge figure on a 320px phone: wider than its box, and short. */
const SCROLLS_SIDEWAYS: BoxSize = { scrollWidth: 253, clientWidth: 198, scrollHeight: 90, clientHeight: 90 }
/** A one-month plan: everything fits, both ways. */
const FITS: BoxSize = { scrollWidth: 544, clientWidth: 544, scrollHeight: 90, clientHeight: 90 }

/** The scroll box the table renders inside. */
const scroller = () => screen.getByRole('table').parentElement as HTMLElement

function projectionOf(overrides: Partial<Projection> = {}): Projection {
  return {
    kind: 'save',
    points: [point(0, 0), point(1, 250), point(2, 500)],
    target: 1000,
    months: 4,
    hasOverflow: false,
    endLabel: 'November 2026',
    ...overrides,
  }
}

/** Every body row as `[month, date, value, % of goal]`, read back out of the rendered table. */
function rows(): string[][] {
  // Row 0 is the header row; the rest are the projection's points.
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => {
      const scoped = within(row)
      const cells = [scoped.getByRole('rowheader')].concat(scoped.getAllByRole('cell'))
      return cells.map((cell) => cell.textContent ?? '')
    })
}

describe('ProjectionTable', () => {
  // Null rather than a no-op, so each test's size stub is undone exactly once.
  let restore: (() => void) | null = null

  beforeEach(() => {
    installResizeObserver()
  })

  afterEach(() => {
    cleanup()
    restore?.()
    restore = null
  })

  it('renders a saving projection with a "Saved" column, "Now" for month 0, and rounded percentages', () => {
    render(<ProjectionTable projection={projectionOf()} />)

    expect(screen.getByRole('columnheader', { name: 'Saved' })).toBeTruthy()
    expect(screen.queryByRole('columnheader', { name: 'Repaid' })).toBeNull()

    // £0 / £250 / £500 against a £1,000 target -> 0% / 25% / 50%.
    expect(rows()).toEqual([
      ['Now', 'Jul 2026', '£0', '0%'],
      ['1', 'M1 2026', '£250', '25%'],
      ['2', 'M2 2026', '£500', '50%'],
    ])
  })

  it('rounds a fractional percentage rather than truncating it', () => {
    // 333/1000 rounds up to 33%, 666/1000 to 67% — a floor would give 66%.
    render(<ProjectionTable projection={projectionOf({ points: [point(0, 0), point(1, 333), point(2, 666)] })} />)

    expect(rows().map((row) => row[3])).toEqual(['0%', '33%', '67%'])
  })

  it('words a finance projection as "Repaid"', () => {
    render(<ProjectionTable projection={projectionOf({ kind: 'finance', points: [point(0, 0), point(1, 100)], target: 1200 })} />)

    expect(screen.getByRole('columnheader', { name: 'Repaid' })).toBeTruthy()
    expect(screen.queryByRole('columnheader', { name: 'Saved' })).toBeNull()
  })

  // A 0 target is unreachable from derive.ts/vehicle.ts (both only build a
  // projection for a target above 0 — see the comment at the guard), so it's
  // pinned down by rendering one directly rather than via a "realistic" scenario.
  it('renders 0% for every row when the target is 0, rather than NaN or Infinity', () => {
    // target === 0 would make value/target NaN (at month 0) or Infinity
    // (thereafter) without the guard on the "% of goal" cell.
    const { container } = render(<ProjectionTable projection={projectionOf({ target: 0 })} />)

    expect(rows().map((row) => row[3])).toEqual(['0%', '0%', '0%'])
    expect(container.innerHTML).not.toContain('NaN')
    expect(container.innerHTML).not.toContain('Infinity')
  })

  // #397: on a phone the "% of goal" column sat out of view, and the box that
  // scrolled to it had no name, no role and no tab stop.
  describe('on a phone (#397)', () => {
    it('shows the abbreviated date, with the full month in its title', () => {
      render(<ProjectionTable projection={projectionOf()} />)

      // "December 2026" was what pushed the last column out of view.
      const date = screen.getByText('Jul 2026')
      expect(date.tagName).toBe('ABBR')
      expect(date.getAttribute('title')).toBe('July 2026')
      // An abbr's dotted underline would read as a link-like affordance.
      expect(date.style.textDecoration).toBe('none')
    })

    it('lets only the date cells and the headings wrap, so no figure breaks across lines', () => {
      render(<ProjectionTable projection={projectionOf()} />)

      const firstRow = within(screen.getAllByRole('row')[1])
      const [date, value, share] = firstRow.getAllByRole('cell')
      expect(date.style.whiteSpace).toBe('normal')
      expect(value.style.whiteSpace).toBe('nowrap')
      expect(share.style.whiteSpace).toBe('nowrap')
      expect(firstRow.getByRole('rowheader').style.whiteSpace).toBe('nowrap')
      for (const heading of screen.getAllByRole('columnheader')) expect(heading.style.whiteSpace).toBe('normal')
    })

    it('narrows the side padding on a phone only, keeping 10px on a desktop', () => {
      render(<ProjectionTable projection={projectionOf()} />)

      // The custom property is defined only under the 600px breakpoint.
      for (const cell of [...screen.getAllByRole('columnheader'), ...screen.getAllByRole('cell')]) {
        expect(cell.style.padding).toBe('5px var(--projection-cell-padding-x, 10px)')
      }
    })

    it('is a named region in the tab order while it scrolls down', () => {
      restore = stubBox(SCROLLS_DOWN)
      render(<ProjectionTable projection={projectionOf()} />)

      const region = screen.getByRole('region', { name: 'Month-by-month projection' })
      expect(region).toBe(scroller())
      expect(region.getAttribute('tabindex')).toBe('0')
      // The focus ring comes from the .projection-scroller rule in index.css.
      expect(region.className).toBe('projection-scroller')
      // Scrolls both ways, so a too-wide figure can be reached too.
      expect(region.style.overflow).toBe('auto')
      expect(region.style.maxHeight).toBe('208px')
    })

    it('is a named region in the tab order while it scrolls sideways', () => {
      restore = stubBox(SCROLLS_SIDEWAYS)
      render(<ProjectionTable projection={projectionOf()} />)

      expect(screen.getByRole('region', { name: 'Month-by-month projection' }).getAttribute('tabindex')).toBe('0')
    })

    it('adds no tab stop when everything fits, as for a one-month plan', () => {
      restore = stubBox(FITS)
      render(<ProjectionTable projection={projectionOf({ points: [point(0, 0), point(1, 1000)] })} />)

      expect(screen.queryByRole('region')).toBeNull()
      expect(scroller().hasAttribute('tabindex')).toBe(false)
      expect(scroller().hasAttribute('aria-label')).toBe(false)
    })

    it('becomes reachable when its content outgrows it, and stops when it fits again', () => {
      // The rows change with the plan while the box stays 208px tall, so the
      // table itself is watched as well as the box.
      restore = stubBox(FITS)
      render(<ProjectionTable projection={projectionOf()} />)
      expect(observedElementCount()).toBe(2)
      expect(screen.queryByRole('region')).toBeNull()

      restore()
      restore = stubBox(SCROLLS_DOWN)
      act(resizeObserved)
      expect(screen.getByRole('region', { name: 'Month-by-month projection' })).toBeTruthy()

      restore()
      restore = stubBox(FITS)
      act(resizeObserved)
      expect(screen.queryByRole('region')).toBeNull()
    })

    it('stops watching once it unmounts', () => {
      restore = stubBox(FITS)
      const { unmount } = render(<ProjectionTable projection={projectionOf()} />)

      unmount()
      expect(observedElementCount()).toBe(0)
    })
  })
})
