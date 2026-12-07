// @vitest-environment jsdom
import { useState } from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MoneyInput } from './MoneyInput'
import { MONEY_MAX } from '../lib/fields'

// Sizing props are irrelevant to the behaviour under test — one shared set.
const SIZING = {
  accentColor: '#fff',
  fontSize: '20px',
  prefixFontSize: '14px',
  prefixTop: 0,
  paddingBottom: 4,
  paddingLeft: 18,
}

/** A minimal controlled harness, mirroring how every real call site owns the value as a string in state. */
function Harness({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial)
  return <MoneyInput value={value} onChange={setValue} {...SIZING} />
}

// Distinct, unmistakable colours: an assertion on one can't pass by coincidence
// if the focused/idle ternary is inverted or collapsed to a single branch.
const ACCENT = '#ff0000'
const IDLE = '#0000ff'
const ACCENT_RGB = 'rgb(255, 0, 0)'
const IDLE_RGB = 'rgb(0, 0, 255)'

// A concrete border width, so jsdom parses the `border-bottom` shorthand into
// its longhands and `borderBottomColor` can be read directly. Production passes
// a `var(...)` width, which jsdom leaves as an unparsed shorthand — the last
// case below asserts that real configuration through `style.borderBottom`.
const UNDERLINE = { ...SIZING, accentColor: ACCENT, idleColor: IDLE, borderWidth: '2px' }

const getInput = () => screen.getByPlaceholderText<HTMLInputElement>('0')

describe('MoneyInput', () => {
  afterEach(cleanup)

  it('passes an ordinary positive amount through unchanged', () => {
    render(<Harness />)
    fireEvent.change(getInput(), { target: { value: '1500' } })
    expect(getInput().value).toBe('1500')
  })

  it('clamps a typed negative number to 0 so the display and calculations agree', () => {
    render(<Harness initial="500" />)
    fireEvent.change(getInput(), { target: { value: '-500' } })
    expect(getInput().value).toBe('0')
  })

  it('clamps a pasted negative number to 0', () => {
    render(<Harness />)
    // A paste surfaces as a single change event carrying the pasted text.
    fireEvent.change(getInput(), { target: { value: '-100' } })
    expect(getInput().value).toBe('0')
  })

  it('never lets a bare "-" produce NaN downstream, without crashing', () => {
    render(<Harness />)
    fireEvent.change(getInput(), { target: { value: '-' } })
    // A number input reports a lone "-" as the empty string (jsdom matches
    // browsers here); if one ever did surface, the clamp maps it to "0".
    // Either way nothing NaN-able can land in state.
    expect(['', '0']).toContain(getInput().value)
  })

  it.each([
    ['a value one above the cap', String(MONEY_MAX + 1)],
    ['exponent notation', '1e308'],
    ['a long digit string', '9'.repeat(40)],
    ['a figure well above it', '5000000000'],
  ])('clamps %s down to the cap, so the display and calculations agree (#354)', (_label, typed) => {
    // 1e308 printed a 300-digit figure that ran ~2,800px off the result card.
    // Clamped rather than blanked: a very large paste is someone reaching for
    // the biggest number there is, and losing what they typed would be worse.
    render(<Harness initial="500" />)
    fireEvent.change(getInput(), { target: { value: typed } })
    expect(getInput().value).toBe(String(MONEY_MAX))
  })

  it('leaves a value at the cap, and ordinary figures, exactly as typed', () => {
    // The bound is inclusive, and nothing below it is touched.
    for (const typed of [String(MONEY_MAX), '999999999', '1200', '1200.50', '0']) {
      cleanup()
      render(<Harness initial="500" />)
      fireEvent.change(getInput(), { target: { value: typed } })
      expect(getInput().value).toBe(typed)
    }
  })

  it('advertises both bounds to the browser', () => {
    render(<Harness />)
    expect(getInput().getAttribute('min')).toBe('0')
    expect(getInput().getAttribute('max')).toBe(String(MONEY_MAX))
  })

  it('blocks the minus key at the keystroke', () => {
    render(<Harness />)
    // fireEvent returns false when a handler called preventDefault.
    expect(fireEvent.keyDown(getInput(), { key: '-' })).toBe(false)
    expect(fireEvent.keyDown(getInput(), { key: '5' })).toBe(true)
  })

  it('still forwards other keystrokes to a caller-supplied onKeyDown', () => {
    const onKeyDown = vi.fn()
    render(<MoneyInput value="" onChange={() => {}} onKeyDown={onKeyDown} {...SIZING} />)
    fireEvent.keyDown(getInput(), { key: 'Enter' })
    expect(onKeyDown).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(getInput(), { key: '-' })
    expect(onKeyDown).toHaveBeenCalledTimes(2) // forwarded even when the "-" itself is blocked
  })

  it('allows clearing the field to empty', () => {
    render(<Harness initial="250" />)
    fireEvent.change(getInput(), { target: { value: '' } })
    expect(getInput().value).toBe('')
  })

  // The `focused` state exists only to pick the underline colour, so a flipped
  // or collapsed ternary here is a silent visual regression on every price,
  // take-home and optional budget field.
  describe('focus/blur underline colour', () => {
    it('starts on the idle colour before any interaction', () => {
      render(<MoneyInput value="" onChange={() => {}} {...UNDERLINE} />)
      expect(getInput().style.borderBottomColor).toBe(IDLE_RGB)
    })

    it('switches the underline to the accent colour on focus', () => {
      render(<MoneyInput value="" onChange={() => {}} {...UNDERLINE} />)
      fireEvent.focus(getInput())
      expect(getInput().style.borderBottomColor).toBe(ACCENT_RGB)
    })

    it('reverts the underline to the idle colour on blur', () => {
      render(<MoneyInput value="" onChange={() => {}} {...UNDERLINE} />)
      fireEvent.focus(getInput())
      fireEvent.blur(getInput())
      expect(getInput().style.borderBottomColor).toBe(IDLE_RGB)
    })

    it('keeps the accent underline across focus and blur when idleColor is omitted', () => {
      // `idleColor` defaults to `accentColor` for the hero fields, which
      // show the accent throughout (and so need the focus ring, #387). Asserted separately so that default can't
      // be the only thing the two cases above are really exercising.
      render(<MoneyInput value="" onChange={() => {}} {...SIZING} accentColor={ACCENT} borderWidth="2px" />)
      expect(getInput().style.borderBottomColor).toBe(ACCENT_RGB)
      fireEvent.focus(getInput())
      expect(getInput().style.borderBottomColor).toBe(ACCENT_RGB)
      fireEvent.blur(getInput())
      expect(getInput().style.borderBottomColor).toBe(ACCENT_RGB)
    })

    it('still flips with the production `var(...)` border width', () => {
      // No `borderWidth` override: the component's default is a CSS custom
      // property, which jsdom keeps as a verbatim shorthand string rather than
      // splitting out `borderBottomColor`.
      render(<MoneyInput value="" onChange={() => {}} {...SIZING} accentColor={ACCENT} idleColor={IDLE} />)
      expect(getInput().style.borderBottom).toContain(IDLE)
      fireEvent.focus(getInput())
      expect(getInput().style.borderBottom).toContain(ACCENT)
      fireEvent.blur(getInput())
      expect(getInput().style.borderBottom).toContain(IDLE)
    })
  })
  // #387: the headline fields keep the accent underline whether focused or
  // not, so they take the global :focus-visible ring instead. jsdom can't
  // match :focus-visible, so these pin the inline outline that decides whether
  // that rule gets through: an inline `none` beats it. The e2e spec
  // focus-ring-contrast.spec.ts checks the ring itself in a real browser.
  describe('focus ring', () => {
    it('suppresses the ring by default, leaving the underline as the cue', () => {
      render(<MoneyInput value="" onChange={() => {}} {...UNDERLINE} />)
      fireEvent.focus(getInput())
      expect(getInput().style.outlineStyle).toBe('none')
    })

    it('leaves the outline to the stylesheet with focusRing, focused or not', () => {
      render(<MoneyInput value="" onChange={() => {}} {...SIZING} focusRing />)
      expect(getInput().style.outlineStyle).toBe('')
      fireEvent.focus(getInput())
      expect(getInput().style.outlineStyle).toBe('')
    })

    it('keeps the underline behaviour alongside the ring', () => {
      render(<MoneyInput value="" onChange={() => {}} {...UNDERLINE} focusRing />)
      expect(getInput().style.borderBottomColor).toBe(IDLE_RGB)
      fireEvent.focus(getInput())
      expect(getInput().style.borderBottomColor).toBe(ACCENT_RGB)
    })
  })

  // #298: the headline price and salary fields pass a token that scales with
  // their font size, so the room kept for the "£" can't fall out of step with
  // the digits beside it. The six smaller budget fields still pass pixels.
  describe('paddingLeft', () => {
    it('treats a number as pixels', () => {
      render(<MoneyInput value="" onChange={() => {}} {...SIZING} paddingLeft={18} accentColor={ACCENT} />)
      expect(getInput().style.paddingLeft).toBe('18px')
    })

    it('passes a CSS length string through untouched, with no "px" appended', () => {
      render(<MoneyInput value="" onChange={() => {}} {...SIZING} paddingLeft="var(--pad-price-left)" accentColor={ACCENT} />)
      expect(getInput().style.paddingLeft).toBe('var(--pad-price-left)')
    })

    it('leaves the other padding alone either way', () => {
      // paddingBottom is still a plain number: only the left side needed to
      // become a length, and the shorthand must not mangle the rest.
      render(<MoneyInput value="" onChange={() => {}} {...SIZING} paddingLeft="var(--pad-price-left)" accentColor={ACCENT} />)
      expect(getInput().style.paddingBottom).toBe(`${SIZING.paddingBottom}px`)
      expect(getInput().style.paddingTop).toBe('0px')
      expect(getInput().style.paddingRight).toBe('0px')
    })

    it('handles a zero padding rather than dropping it', () => {
      render(<MoneyInput value="" onChange={() => {}} {...SIZING} paddingLeft={0} accentColor={ACCENT} />)
      expect(getInput().style.paddingLeft).toBe('0px')
    })
  })
})
