// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { BreakdownRow } from './BreakdownRow'
import { TotalRow } from './TotalRow'

// One label/value line in a result card's breakdown box. Its branches are
// `total` and `kind`, and what each switches on is a visual contract: the rule
// and padding above are all that set a box's bottom line apart from the rows
// over it, and the per-kind sizing is what keeps a figure whole and lets free
// text wrap. A test that only reads text wouldn't notice either change. The
// cards pass pre-formatted strings, so the row must also show them untouched.

/** The row and its two spans, label first. */
function parts(container: HTMLElement) {
  const row = container.firstElementChild
  if (!(row instanceof HTMLElement)) throw new Error('expected BreakdownRow to render an element')
  const [label, value] = Array.from(row.children) as HTMLElement[]
  return { row, label, value }
}

describe('BreakdownRow', () => {
  afterEach(cleanup)

  it('renders the label then the value, the order the figures are read in', () => {
    const { row, label, value } = parts(render(<BreakdownRow label="DEPOSIT / PART-EX" value="£2,500" kind="figure" />).container)

    expect(row.children).toHaveLength(2)
    expect(label.textContent).toBe('DEPOSIT / PART-EX')
    expect(value.textContent).toBe('£2,500')
  })

  it('dims the label and gives the value the primary text colour', () => {
    const { label, value } = parts(render(<BreakdownRow label="FUEL" value="£90" kind="figure" />).container)

    expect(label.style.color).toBe('var(--text-secondary-dim)')
    expect(value.style.color).toBe('var(--text-primary)')
  })

  it('pushes the label and value to either end of the row', () => {
    const { row } = parts(render(<BreakdownRow label="FUEL" value="£90" kind="figure" />).container)

    expect(row.style.display).toBe('flex')
    expect(row.style.justifyContent).toBe('space-between')
  })

  it('has no rule or padding above it by default', () => {
    const { row } = parts(render(<BreakdownRow label="FUEL" value="£90" kind="figure" />).container)

    expect(row.style.borderTop).toBe('')
    expect(row.style.paddingTop).toBe('')
  })

  it('sets a total row off with a 1px rule and 9px of padding above it', () => {
    const { row } = parts(render(<BreakdownRow label="TOTAL / MONTH" value="£389" kind="figure" total />).container)

    expect(row.style.borderTop).toBe('1px solid var(--tile-border-neutral)')
    expect(row.style.paddingTop).toBe('9px')
  })

  it('renders total={false} exactly as it renders with total left out', () => {
    const explicit = render(<BreakdownRow label="FUEL" value="£90" kind="figure" total={false} />).container.innerHTML
    const omitted = render(<BreakdownRow label="FUEL" value="£90" kind="figure" />).container.innerHTML

    expect(explicit).toBe(omitted)
  })

  it.each(['figure', 'text'] as const)('shows long, zero and negative values exactly as the card formatted them, as a %s', (kind) => {
    // No truncation and no re-formatting: the strings arrive ready to show.
    for (const value of ['2019 Volkswagen Golf 1.5 TSI Life — £14,750', '£0', '-£1,240']) {
      expect(parts(render(<BreakdownRow label="CAR" value={value} kind={kind} />).container).value.textContent).toBe(value)
      cleanup()
    }
  })

  // #297: with a plain space-between and no gap, a long label and its amount
  // squeezed each other at 320px — they ran together with no space
  // (`POSTGRADUATE-£61.00`) and the amount overflowed the box's right edge
  // instead of the label wrapping. These four styles are the whole fix, and
  // they are asserted on an ordinary row *and* on a TotalRow, so the box's
  // bottom line keeps its rule and padding as well as the new sizing.
  describe('a figure row (#297)', () => {
    const cases = [
      ['an ordinary row', <BreakdownRow key="row" label="NATIONAL INSURANCE" value="−£137.53" kind="figure" />] as const,
      ['a total row', <TotalRow key="total" label="TAKE-HOME" value="£2,195.69" kind="figure" />] as const,
    ]

    it.each(cases)('separates the label from the amount on %s', (_name, element) => {
      const { row } = parts(render(element).container)

      // The gap is what stops `POSTGRADUATE` touching `-£61.00`.
      expect(row.style.gap).toBe('12px')
      // So a wrapped two-line label lines up with its amount on the first line.
      expect(row.style.alignItems).toBe('baseline')
      // The amount never moves onto a line of its own.
      expect(row.style.flexWrap).toBe('')
    })

    it.each(cases)('lets the label shrink and keeps the amount whole on %s', (_name, element) => {
      const { label, value } = parts(render(element).container)

      // A flex item won't shrink below its content width without this, which
      // is why the amount was pushed out of the box rather than the label
      // wrapping.
      expect(label.style.minWidth).toBe('0px')

      // The amount is the figure people check against a real payslip, so it
      // must never shrink, wrap or be clipped.
      expect(value.style.flexShrink).toBe('0')
      expect(value.style.whiteSpace).toBe('nowrap')
      expect(value.style.textAlign).toBe('right')
    })

    it.each(cases)('applies none of the free-text sizing on %s', (_name, element) => {
      // #355's styles belong to text rows only: a figure that could break
      // mid-number, or a label held at its full width, would undo #297.
      const { label, value } = parts(render(element).container)

      expect(label.style.minWidth).not.toBe('min-content')
      expect(value.style.overflowWrap).toBe('')
      expect(value.style.flexGrow).toBe('')
      expect(value.style.flexBasis).toBe('')
    })

    it("keeps a total row's rule and padding alongside the new sizing", () => {
      // Guards against the #297 styles being spread in a way that drops the
      // `total` branch's own styles.
      const { row } = parts(render(<TotalRow label="TAKE-HOME" value="£2,195.69" kind="figure" />).container)

      expect(row.style.borderTop).toBe('1px solid var(--tile-border-neutral)')
      expect(row.style.paddingTop).toBe('9px')
      expect(row.style.gap).toBe('12px')
    })

    it('does not let the label opt out of shrinking, whatever its length', () => {
      // The longest payslip labels are the ones that overflowed. An empty
      // label and a very long one must get the same treatment.
      for (const label of ['', 'A', 'NATIONAL INSURANCE', 'POSTGRADUATE LOAN', 'DEPOSIT / PART-EX AND EVERYTHING ELSE']) {
        const parsed = parts(render(<BreakdownRow label={label} value="−£1,234.56" kind="figure" />).container)
        expect(parsed.label.style.minWidth).toBe('0px')
        expect(parsed.value.style.flexShrink).toBe('0')
        cleanup()
      }
    })
  })

  // GOAL and CAR read `<name> — £<price>`, as long as the name the user typed,
  // and a total can be prose too (#355). Holding those to one line pushed
  // them out of the card — a GOAL value of "2019 Volkswagen Golf 1.5 TSI Life
  // — £14,750" measured 174px past the box's right edge at 320px (#301) — so
  // they wrap. #355 then found the wrapping value squeezing the label into
  // itself (`GOALDining table…`), and a URL-like name running out of the box.
  describe('a text row (#301, #355)', () => {
    const cases = [
      ['an ordinary row', <BreakdownRow key="row" label="GOAL" value="Dining table and six chairs — £1,200" kind="text" />] as const,
      ['a total row', <TotalRow key="total" label="YOU CAN COVER IT" value="£1,200 to spare" kind="text" />] as const,
    ]

    it.each(cases)('lets the value wrap on %s', (_name, element) => {
      const { value } = parts(render(element).container)

      expect(value.style.whiteSpace).toBe('')
      expect(value.style.flexShrink).toBe('1')
      expect(value.style.minWidth).toBe('0px')
      // Everything else about the value is unchanged.
      expect(value.style.textAlign).toBe('right')
      expect(value.style.color).toBe('var(--text-primary)')
    })

    it.each(cases)('breaks a value inside a token with no space in it on %s', (_name, element) => {
      // A pasted URL has no break opportunity, so without this it ran 94px
      // past the box at 320px. `anywhere`, not `break-word`: only `anywhere`
      // lowers the min-content width a flex item is sized against.
      expect(parts(render(element).container).value.style.overflowWrap).toBe('anywhere')
    })

    it.each(cases)('never squeezes the label below its longest word on %s', (_name, element) => {
      // `minWidth: 0` let a long value squash GOAL (30px wide) to 11–16px, so
      // its text ran across the gap into the value.
      expect(parts(render(element).container).label.style.minWidth).toBe('min-content')
    })

    it.each(cases)('drops the value under the label when it has too little room beside it, on %s', (_name, element) => {
      // A label as long as "MORE TAKE-HOME NEEDED" leaves its value a few characters
      // on a phone. Rather than wrap into a column that narrow, the value asks
      // for 10ch beside the label, and takes a line of its own when it can't
      // have it — kept close under the label, so the two still read as a row.
      const { row, value } = parts(render(element).container)

      expect(row.style.flexWrap).toBe('wrap')
      expect(value.style.flexBasis).toBe('10ch')
      expect(value.style.flexGrow).toBe('1')
      // 2px between the lines, 12px between the columns.
      expect(row.style.gap).toBe('2px 12px')
      expect(row.style.alignItems).toBe('baseline')
    })

    it("keeps a text total's rule and padding", () => {
      const { row } = parts(render(<TotalRow label="PAY RISE NEEDED" value="£4,800/yr" kind="text" />).container)

      expect(row.style.borderTop).toBe('1px solid var(--tile-border-neutral)')
      expect(row.style.paddingTop).toBe('9px')
    })
  })

  it('renders the two kinds differently, so neither can quietly become the other', () => {
    // The point of #331: a call site's choice of kind has to change something.
    const figure = render(<BreakdownRow label="GOAL" value="Sofa — £1,200" kind="figure" />).container.innerHTML
    const text = render(<BreakdownRow label="GOAL" value="Sofa — £1,200" kind="text" />).container.innerHTML

    expect(figure).not.toBe(text)
  })
})
