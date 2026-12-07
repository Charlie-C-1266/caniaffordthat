// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { BreakdownBox } from './BreakdownBox'
import { BreakdownRow } from './BreakdownRow'
import { TotalRow } from './TotalRow'

// The box every result breakdown sits in. Its only branch is the optional
// heading — the vehicle card runs two headed boxes ("Monthly costs", "The
// deal") while the standard card's single box goes without — and nothing
// pinned it, so a refactor could drop the heading, or leave an empty element
// in its place, and still pass today's suite. The rows inside it have their
// own tests, in BreakdownRow.test.tsx and TotalRow.test.tsx.

/** The box itself — the single element `BreakdownBox` renders. */
function box(container: HTMLElement): HTMLElement {
  const el = container.firstElementChild
  if (!(el instanceof HTMLElement)) throw new Error('expected BreakdownBox to render an element')
  return el
}

describe('BreakdownBox', () => {
  afterEach(cleanup)

  it('renders its children', () => {
    const { container } = render(
      <BreakdownBox label="Plan breakdown">
        <BreakdownRow label="SPARE CASH" value="£420" kind="figure" />
      </BreakdownBox>,
    )

    expect(screen.getByText('SPARE CASH')).toBeTruthy()
    expect(screen.getByText('£420')).toBeTruthy()
    expect(box(container).children).toHaveLength(1)
  })

  it('renders the heading when one is provided', () => {
    const { container } = render(
      <BreakdownBox heading="Monthly costs">
        <BreakdownRow label="FUEL" value="£90" kind="figure" />
      </BreakdownBox>,
    )

    expect(screen.getByText('Monthly costs')).toBeTruthy()
    // The heading comes first, ahead of the rows it labels.
    const [heading, row] = Array.from(box(container).children)
    expect(heading.textContent).toBe('Monthly costs')
    expect(row.textContent).toBe('FUEL£90')
  })

  it('renders no heading element at all when the heading is omitted', () => {
    const { container } = render(
      <BreakdownBox label="Plan breakdown">
        <BreakdownRow label="FUEL" value="£90" kind="figure" />
      </BreakdownBox>,
    )

    // Not merely blank text: there must be no leftover element, or the
    // standard card's single unheaded box would carry a stray gap.
    const children = Array.from(box(container).children)
    expect(children).toHaveLength(1)
    expect(children[0].textContent).toBe('FUEL£90')
  })

  it('renders no heading element when the heading is an empty string', () => {
    const { container } = render(
      <BreakdownBox heading="">
        <BreakdownRow label="FUEL" value="£90" kind="figure" />
      </BreakdownBox>,
    )

    const children = Array.from(box(container).children)
    expect(children).toHaveLength(1)
    expect(children[0].textContent).toBe('FUEL£90')
    // Nor a name pointing at a heading that isn't there.
    expect(box(container).hasAttribute('aria-labelledby')).toBe(false)
  })

  it('lays out a heading, rows and a bottom line in the order they are written', () => {
    const { container } = render(
      <BreakdownBox heading="The deal">
        <BreakdownRow label="CAR" value="£14,750" kind="text" />
        <BreakdownRow label="DEPOSIT / PART-EX" value="£2,500" kind="figure" />
        <TotalRow label="DUE UPFRONT" value="£2,500" kind="figure" />
      </BreakdownBox>,
    )

    // The shape of a real vehicle-card box: heading, rows, then the
    // emphasised bottom line.
    expect(Array.from(box(container).children).map((c) => c.textContent)).toEqual([
      'The deal',
      'CAR£14,750',
      'DEPOSIT / PART-EX£2,500',
      'DUE UPFRONT£2,500',
    ])
  })

  // #332: the boxes were unlabelled divs, so a screen reader went from one set
  // of figures into the next with nothing to say which it was in, and the e2e
  // specs could only find them by their `mono` font class and their order.
  describe('its accessible name (#332)', () => {
    it('is a group named by its heading when it has one', () => {
      render(
        <BreakdownBox heading="The deal">
          <BreakdownRow label="CAR" value="£14,750" kind="text" />
        </BreakdownBox>,
      )

      const group = screen.getByRole('group', { name: 'The deal' })
      // Named by the visible heading itself, not a copy of its text, so the
      // two can't drift apart.
      const headingId = group.getAttribute('aria-labelledby') ?? ''
      expect(headingId).not.toBe('')
      expect(document.getElementById(headingId)?.textContent).toBe('The deal')
      expect(group.hasAttribute('aria-label')).toBe(false)
    })

    it('is a group named by its label when it has no heading', () => {
      render(
        <BreakdownBox label="Plan breakdown">
          <BreakdownRow label="GOAL" value="Sofa — £1,200" kind="text" />
        </BreakdownBox>,
      )

      const group = screen.getByRole('group', { name: 'Plan breakdown' })
      expect(group.getAttribute('aria-label')).toBe('Plan breakdown')
      expect(group.hasAttribute('aria-labelledby')).toBe(false)
      // The label is read out, not shown.
      expect(screen.queryByText('Plan breakdown')).toBeNull()
    })

    it('gives two headed boxes on one card names of their own', () => {
      // The vehicle card's pair: each heading needs its own id, or both boxes
      // would be named by whichever came first.
      render(
        <>
          <BreakdownBox heading="Monthly costs">
            <BreakdownRow label="FUEL" value="£90" kind="figure" />
          </BreakdownBox>
          <BreakdownBox heading="The deal">
            <BreakdownRow label="CAR" value="£14,750" kind="text" />
          </BreakdownBox>
        </>,
      )

      expect(screen.getByRole('group', { name: 'Monthly costs' }).textContent).toContain('FUEL')
      expect(screen.getByRole('group', { name: 'The deal' }).textContent).toContain('CAR')
    })
  })
})
