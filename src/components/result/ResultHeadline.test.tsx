// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { ResultHeadline } from './ResultHeadline'

// Every result the user sees is headed by this component's `h2` (the result
// step's heading, under the page's single h1) — so a refactor that demoted the
// headline to a `div`, swapped the eyebrow and sub-line, or dropped the
// caller-supplied eyebrow colour (the one thing that differs between a "Yes"
// and a "No") would still pass the cards' own tests. These assert on the rendered text, the element roles and the
// colour actually applied, not on the component's internals.

/** The eyebrow, headline and sub-line in the order the component renders them, inside its one wrapper. */
function parts(container: HTMLElement) {
  const wrapper = container.firstElementChild
  if (!(wrapper instanceof HTMLElement)) throw new Error('expected ResultHeadline to render an element')
  const [eyebrow, headline, subheadline] = Array.from(wrapper.children) as HTMLElement[]
  return { wrapper, eyebrow, headline, subheadline }
}

/** The headline's inline font size, for a given headline. */
function fontSizeFor(headline: string): string {
  const { container } = render(<ResultHeadline eyebrow="YES" eyebrowColor="var(--accent-savings)" headline={headline} subheadline="sub" />)
  const size = parts(container).headline.style.fontSize
  cleanup()
  return size
}

describe('ResultHeadline', () => {
  afterEach(cleanup)

  it('renders the eyebrow, the headline as an h2, and the sub-line', () => {
    const { container } = render(
      <ResultHeadline
        eyebrow="YOU CAN AFFORD THIS"
        eyebrowColor="var(--accent-savings)"
        headline="£240 a month"
        subheadline="Put that aside each month and you hit the goal on time."
      />,
    )

    const { eyebrow, headline, subheadline } = parts(container)

    expect(eyebrow.textContent).toBe('YOU CAN AFFORD THIS')
    expect(headline.tagName).toBe('H2')
    expect(headline.textContent).toBe('£240 a month')
    expect(subheadline.tagName).toBe('P')
    expect(subheadline.textContent).toBe('Put that aside each month and you hit the goal on time.')

    // Document order: eyebrow, then headline, then sub-line.
    expect(container.textContent).toBe('YOU CAN AFFORD THIS£240 a monthPut that aside each month and you hit the goal on time.')
  })

  it('paints the eyebrow in the colour the card supplies', () => {
    const { container: yes } = render(
      <ResultHeadline eyebrow="YES" eyebrowColor="var(--accent-savings)" headline="£240" subheadline="sub" />,
    )
    const { container: no } = render(<ResultHeadline eyebrow="NO" eyebrowColor="var(--text-tertiary)" headline="£900" subheadline="sub" />)

    // The accent on a "Yes", the neutral tone on a "No" — the colour is the
    // caller's, so it must reach the element unchanged rather than being
    // decided here.
    expect(parts(yes).eyebrow.style.color).toBe('var(--accent-savings)')
    expect(parts(no).eyebrow.style.color).toBe('var(--text-tertiary)')
    expect(parts(yes).eyebrow.style.color).not.toBe(parts(no).eyebrow.style.color)
  })

  it('renders exactly one heading, and never an h1', () => {
    render(<ResultHeadline eyebrow="YES" eyebrowColor="var(--accent-savings)" headline="£240" subheadline="sub" />)

    // The headline is the component's only heading: promoting the eyebrow or
    // sub-line to one too would split a single result into several headings
    // for a screen reader.
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
    // An h1 here would be the calculator page's second, alongside the goal
    // picker's question — the whole point of the h2.
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
  })

  it('renders without throwing when the eyebrow or sub-line is empty', () => {
    const { container } = render(<ResultHeadline eyebrow="" eyebrowColor="var(--text-tertiary)" headline="£240 a month" subheadline="" />)

    const { eyebrow, headline, subheadline } = parts(container)

    // The headline still carries the figure; the two optional-in-practice
    // lines are simply blank.
    expect(headline.tagName).toBe('H2')
    expect(headline.textContent).toBe('£240 a month')
    expect(eyebrow.textContent).toBe('')
    expect(subheadline.textContent).toBe('')
    expect(container.textContent).toBe('£240 a month')
  })

  // #361: at 320px a fixed 42px headline ran past the card — "£20,833/mo" by
  // 30px — and a price can now reach £1,000,000,000. The size is capped by
  // the longest run of the headline that can't break, measured against the
  // wrapper's width (`cqi`). The e2e spec measures the result in a browser;
  // these pin the sum that produces it.
  describe('its size (#361)', () => {
    it('makes the wrapper the size container the headline measures itself against', () => {
      const { container } = render(<ResultHeadline eyebrow="YES" eyebrowColor="x" headline="£240/mo" subheadline="sub" />)

      expect(parts(container).wrapper.style.containerType).toBe('inline-size')
    })

    it('never goes above the design size, which the token holds', () => {
      expect(fontSizeFor('£240/mo')).toMatch(/^min\(var\(--fs-result-headline\), /)
    })

    it.each([
      // 10 characters at 0.6em each: 6em.
      ['an everyday monthly figure', '£20,833/mo', 'calc(100cqi / 6)'],
      // The largest a price can be, MONEY_MAX: 17 characters, 10.2em.
      ['the largest figure a price allows', '£1,000,000,000/mo', 'calc(100cqi / 10.2)'],
      // Breaks only after the dash, so the longer half decides: "September 2027", 14 characters.
      ['a how-long headline', '10\u00a0months\u00a0— September\u00a02027', 'calc(100cqi / 8.4)'],
      // Prose breaks at every space; its longest words, "already" and "covered", are 7 characters: 4.2em.
      ['a headline in words', "You're already covered", 'calc(100cqi / 4.2)'],
    ])('fits %s to the width by its longest unbreakable run', (_name, headline, fit) => {
      expect(fontSizeFor(headline)).toBe(`min(var(--fs-result-headline), ${fit})`)
    })

    it('treats an empty headline as one character rather than dividing by zero', () => {
      expect(fontSizeFor('')).toBe('min(var(--fs-result-headline), calc(100cqi / 0.6))')
    })
  })
})
