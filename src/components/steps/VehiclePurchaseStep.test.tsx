// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { screen, cleanup, fireEvent, act } from '@testing-library/react'
import { renderWithCalculator, calculator } from '../../test/renderWithCalculator'
import { VehiclePurchaseStep } from './VehiclePurchaseStep'
import { TERM_RANGES, UK_AVERAGE_ANNUAL_MILES, estimateBalloon } from '../../lib/vehicle'
import { fmt } from '../../lib/calculations'
import type { CalculatorState, VehicleFinanceMethod } from '../../state/types'

// Switching purchase method silently pulls the current term into the new
// method's range, because derive/vehicle.ts trusts state.term as already
// valid for the selected method. Nothing exercised that clamp — e2e only
// walks the default method's happy path — so a clamp in the wrong direction,
// or one that fired on the cash branch, would reach the monthly-payment
// maths unnoticed.
//
// The bounds come from the real TERM_RANGES rather than hard-coded guesses,
// so widening a range can't silently leave a case testing nothing.
//
// Beyond the clamp, this file covers the rest of what the step renders: the
// cash summary, the term and APR sliders, and the PCP balloon — its
// quote-vs-estimate choice, the age and mileage inputs behind the estimate,
// and the estimated figure itself. The balloon is the largest single number
// in a PCP result and the one nobody is shown on a quote until signing, so a
// wrong figure here misprices the whole deal.

const STEP_INDEX = 2
const noop = () => {}

const PRICE = '18000'

/** Every index the step asked to scroll to, so Enter-to-advance can be read off it. */
const advanced: number[] = []

/** Renders the purchase step with arbitrary seeded state, on the car goal. */
function renderStep(state: Partial<CalculatorState> = {}) {
  renderWithCalculator(
    <VehiclePurchaseStep index={STEP_INDEX} panelRef={noop} wrapperRef={noop} scrollToIndex={(i) => advanced.push(i)} />,
    { goalId: 'car', itemPrice: PRICE, ...state },
  )
}

/** Renders the purchase step with a controlled starting method and term. */
function renderPurchaseStep(term: number, vehicleMethod: VehicleFinanceMethod = 'loan') {
  renderStep({ vehicleMethod, term })
}

const methodChip = (label: string) => screen.getByRole('button', { name: label })
/** The term the step currently holds — the value derive/vehicle.ts will read. */
const currentTerm = () => calculator().state.term
/** The term as the slider shows it, so the read-out can't drift from state. */
const termSliderValue = () => Number(screen.getByRole<HTMLInputElement>('slider', { name: 'Term length' }).value)
const slider = (name: string) => screen.getByRole<HTMLInputElement>('slider', { name })
/** The single numeric input on screen: the quoted balloon, or the mileage field behind the estimate. */
const numberInput = () => screen.getByRole<HTMLInputElement>('spinbutton')
const balloonModeButton = (label: string) => screen.getByRole('button', { name: label })

/**
 * The step tile's padding, as it reaches the DOM. Since #316 each step passes
 * `var(--tile-padding-*, <today's desktop value>)`: the property is defined
 * only under the phone media query, so the fallback is what keeps desktop
 * exactly as it was, and a pixel-only string here would mean a step had been
 * left behind.
 */
const tilePadding = () => document.querySelector<HTMLElement>('[style*="--tile-padding-x"]')?.style.padding ?? ''

describe('VehiclePurchaseStep term clamping', () => {
  afterEach(() => {
    cleanup()
    advanced.length = 0
  })

  it("clamps a too-long term down to the new method's maximum", () => {
    // A bank loan runs longer than a PCP is ever sold over.
    const startTerm = TERM_RANGES.loan.max
    renderPurchaseStep(startTerm, 'loan')
    expect(currentTerm()).toBe(startTerm)

    act(() => {
      fireEvent.click(methodChip('PCP'))
    })

    expect(currentTerm()).toBe(TERM_RANGES.pcp.max)
    expect(termSliderValue()).toBe(TERM_RANGES.pcp.max)
  })

  it("clamps a too-short term up to the new method's minimum", () => {
    const startTerm = TERM_RANGES.pcp.min - 6
    renderPurchaseStep(startTerm, 'pcp')
    expect(currentTerm()).toBe(startTerm)

    act(() => {
      fireEvent.click(methodChip('Hire purchase'))
    })

    expect(currentTerm()).toBe(TERM_RANGES.hp.min)
    expect(termSliderValue()).toBe(TERM_RANGES.hp.min)
  })

  it('leaves a term already inside the new range untouched', () => {
    // Comfortably inside both PCP's and HP's bounds.
    const startTerm = Math.round((TERM_RANGES.pcp.min + TERM_RANGES.pcp.max) / 2)
    renderPurchaseStep(startTerm, 'pcp')

    act(() => {
      fireEvent.click(methodChip('Hire purchase'))
    })

    expect(currentTerm()).toBe(startTerm)
    expect(termSliderValue()).toBe(startTerm)
  })

  it('leaves the term completely untouched when switching to cash', () => {
    // Deliberately outside every finance range: cash has nothing to clamp
    // against, and clobbering a term the user won't see again would surprise
    // them if they switched back.
    const startTerm = TERM_RANGES.loan.max + 12
    renderPurchaseStep(startTerm, 'loan')
    const before = currentTerm()

    act(() => {
      fireEvent.click(methodChip('Cash'))
    })

    expect(calculator().state.vehicleMethod).toBe('cash')
    expect(currentTerm()).toBe(before)
    expect(currentTerm()).toBe(startTerm)
    // Cash shows no agreement, so there's no term slider to read it back from.
    expect(screen.queryByRole('slider', { name: 'Term length' })).toBeNull()
  })

  it('re-clamps on the way back out of cash', () => {
    // The term cash preserved is still out of range for a PCP, so selecting
    // one has to clamp it then — the cash branch defers the clamp, it doesn't
    // cancel it.
    renderPurchaseStep(TERM_RANGES.loan.max, 'loan')

    act(() => {
      fireEvent.click(methodChip('Cash'))
    })
    expect(currentTerm()).toBe(TERM_RANGES.loan.max)

    act(() => {
      fireEvent.click(methodChip('PCP'))
    })

    expect(currentTerm()).toBe(TERM_RANGES.pcp.max)
  })

  it('records the chosen method on every branch', () => {
    renderPurchaseStep(TERM_RANGES.pcp.min, 'cash')

    for (const [label, method] of [
      ['PCP', 'pcp'],
      ['Hire purchase', 'hp'],
      ['Bank loan', 'loan'],
      ['Cash', 'cash'],
    ] as const) {
      act(() => {
        fireEvent.click(methodChip(label))
      })
      expect(calculator().state.vehicleMethod).toBe(method)
      expect(methodChip(label).getAttribute('aria-pressed')).toBe('true')
    }
  })
})

describe('VehiclePurchaseStep cash summary', () => {
  afterEach(() => {
    cleanup()
    advanced.length = 0
  })

  it('names what is handed over on the day, net of the deposit', () => {
    renderStep({ vehicleMethod: 'cash', savings: '3000' })

    expect(screen.getByText(fmt(15000))).toBeTruthy()
    expect(screen.getByText(/after your £3,000 deposit \/ part-exchange/)).toBeTruthy()
  })

  it('omits the deposit clause when there is no deposit', () => {
    renderStep({ vehicleMethod: 'cash', savings: '0' })

    expect(screen.getByText(fmt(18000))).toBeTruthy()
    expect(screen.queryByText(/deposit \/ part-exchange/)).toBeNull()
  })

  it.each([
    ['exactly covering the price', PRICE],
    ['larger than the price', '25000'],
  ])('says a deposit %s covers it outright, rather than naming a £0 payment', (_label, savings) => {
    // Someone part-exchanging a car worth as much as, or more than, the one
    // they're buying. The deposit is still capped at the price — no negative
    // figure — but "That's £0 on the day" named a payment that isn't being
    // made (#353).
    renderStep({ vehicleMethod: 'cash', savings })

    expect(screen.getByText(/deposit \/ part-exchange covers the whole price/)).toBeTruthy()
    expect(screen.getByText(fmt(18000))).toBeTruthy() // the capped deposit, not the price - deposit of £0
    expect(screen.queryByText(fmt(0))).toBeNull()
    expect(screen.queryByText(/That's .* on the day/)).toBeNull()
    expect(document.body.textContent).not.toContain('-£')
  })

  it('keeps the "on the day" wording when the deposit is £1 short of the price', () => {
    // The boundary just below: there is still a pound to hand over, so
    // today's copy is exactly what it should say.
    renderStep({ vehicleMethod: 'cash', savings: '17999' })

    expect(screen.getByText(fmt(1))).toBeTruthy()
    expect(screen.getByText(/after your £17,999 deposit \/ part-exchange/)).toBeTruthy()
    expect(screen.queryByText(/covers the whole price/)).toBeNull()
  })

  it.each([
    ['1p', '17999.99', '£0.01', '£17,999.99'],
    ['40p', '17999.60', '£0.40', '£17,999.60'],
    ['49p', '17999.51', '£0.49', '£17,999.51'],
    ['50p', '17999.50', '£0.50', '£17,999.50'],
    ['99p', '17999.01', '£0.99', '£17,999.01'],
    ['£1.50', '17998.50', '£1.50', '£17,998.50'],
  ])('shows %s left on the day exactly, after the exact deposit (#373)', (_label, savings, left, deposit) => {
    // `fmt` rounded under 50p to "That's £0 on the day", and 50p to £1 beside
    // a deposit rounded up to the full price.
    renderStep({ vehicleMethod: 'cash', savings })

    expect(screen.getByText(left)).toBeTruthy()
    expect(screen.getByText(new RegExp(`after your ${deposit.replace('.', '\\.')} deposit / part-exchange`))).toBeTruthy()
    expect(screen.queryByText(fmt(0))).toBeNull()
    expect(screen.queryByText(/covers the whole price/)).toBeNull()
  })

  it('shows the pence on a car priced under 50p with no deposit (#373)', () => {
    renderStep({ vehicleMethod: 'cash', itemPrice: '0.40', savings: '0' })

    expect(screen.getByText('£0.40')).toBeTruthy()
    expect(screen.queryByText(/deposit \/ part-exchange/)).toBeNull()
  })

  it('quotes a deposit in pence to the penny when it covers a price in pence (#373)', () => {
    renderStep({ vehicleMethod: 'cash', itemPrice: '18000.40', savings: '18000.40' })

    expect(screen.getByText(/deposit \/ part-exchange covers the whole price/)).toBeTruthy()
    expect(screen.getByText('£18,000.40')).toBeTruthy()
  })

  it('asks for the price instead of computing against nothing', () => {
    renderStep({ vehicleMethod: 'cash', itemPrice: '' })

    expect(screen.getByText(/Add the car's price in the previous step and we'll show what you'd hand over/)).toBeTruthy()
  })
})

describe('VehiclePurchaseStep term and rate', () => {
  afterEach(() => {
    cleanup()
    advanced.length = 0
  })

  it('writes the term the slider is dragged to', () => {
    renderStep({ vehicleMethod: 'hp', term: TERM_RANGES.hp.min })
    const target = TERM_RANGES.hp.min + 12

    fireEvent.change(slider('Term length'), { target: { value: String(target) } })

    expect(calculator().state.term).toBe(target)
    expect(slider('Term length').getAttribute('aria-valuetext')).toBe(`${target} months`)
  })

  it("bounds the slider by the selected method's own range", () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })

    expect(slider('Term length').getAttribute('min')).toBe(String(TERM_RANGES.pcp.min))
    expect(slider('Term length').getAttribute('max')).toBe(String(TERM_RANGES.pcp.max))

    act(() => {
      fireEvent.click(methodChip('Bank loan'))
    })

    expect(slider('Term length').getAttribute('min')).toBe(String(TERM_RANGES.loan.min))
    expect(slider('Term length').getAttribute('max')).toBe(String(TERM_RANGES.loan.max))
  })

  it('writes the APR', () => {
    renderStep({ vehicleMethod: 'loan', term: TERM_RANGES.loan.min })

    fireEvent.change(slider('Interest rate (APR)'), { target: { value: '11.9' } })

    expect(calculator().state.growth).toBe(11.9)
    expect(slider('Interest rate (APR)').getAttribute('aria-valuetext')).toBe('11.9%')
  })

  it('accepts a 0% APR deal', () => {
    renderStep({ vehicleMethod: 'hp', term: TERM_RANGES.hp.min, growth: 9.9 })

    fireEvent.change(slider('Interest rate (APR)'), { target: { value: '0' } })

    expect(calculator().state.growth).toBe(0)
  })

  it('shows neither slider on the cash branch', () => {
    renderStep({ vehicleMethod: 'cash' })

    expect(screen.queryByRole('slider', { name: 'Term length' })).toBeNull()
    expect(screen.queryByRole('slider', { name: 'Interest rate (APR)' })).toBeNull()
  })
})

describe('VehiclePurchaseStep PCP balloon', () => {
  afterEach(() => {
    cleanup()
    advanced.length = 0
  })

  const QUOTE_LABEL = 'Final payment from your quote'

  it('is asked about on PCP only — HP and a bank loan have no balloon', () => {
    renderStep({ vehicleMethod: 'hp', term: TERM_RANGES.hp.min })
    expect(screen.queryByText(/The final payment \(balloon \/ GMFV\)/)).toBeNull()

    cleanup()
    renderStep({ vehicleMethod: 'loan', term: TERM_RANGES.loan.min })
    expect(screen.queryByText(/The final payment \(balloon \/ GMFV\)/)).toBeNull()

    cleanup()
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })
    expect(screen.getByText(/The final payment \(balloon \/ GMFV\)/)).toBeTruthy()
  })

  it("estimates by default, asking the car's age and mileage", () => {
    // The default, so the flow produces a result without a finance quote in
    // hand — see the step's own comment.
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })

    expect(slider('How old is the car now?')).toBeTruthy()
    expect(screen.getByText('miles')).toBeTruthy()
    expect(screen.queryByText(QUOTE_LABEL)).toBeNull()
  })

  it('takes the quoted figure instead once the user says they have one', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })

    fireEvent.click(balloonModeButton('I have a quote'))

    expect(calculator().state.balloonMode).toBe('known')
    expect(screen.getByText(QUOTE_LABEL)).toBeTruthy()
    // The age and mileage questions only exist to feed the estimate.
    expect(screen.queryByRole('slider', { name: 'How old is the car now?' })).toBeNull()
  })

  it('writes the quoted figure', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min, balloonMode: 'known' })

    fireEvent.change(numberInput(), { target: { value: '7500' } })

    expect(calculator().state.balloonAmount).toBe('7500')
  })

  it('switches back to estimating', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min, balloonMode: 'known' })

    fireEvent.click(balloonModeButton('Estimate it for me'))

    expect(calculator().state.balloonMode).toBe('estimate')
    expect(slider('How old is the car now?')).toBeTruthy()
  })

  it('writes the age, reading 0 back as "Brand new" rather than "0 years"', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })

    fireEvent.change(slider('How old is the car now?'), { target: { value: '0' } })

    expect(calculator().state.vehicleAge).toBe(0)
    expect(slider('How old is the car now?').getAttribute('aria-valuetext')).toBe('Brand new')
  })

  it('says "1 year", not "1 years"', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min, vehicleAge: 1 })

    expect(slider('How old is the car now?').getAttribute('aria-valuetext')).toBe('1 year')
  })

  it('pluralises every other age', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })

    fireEvent.change(slider('How old is the car now?'), { target: { value: '12' } })

    expect(slider('How old is the car now?').getAttribute('aria-valuetext')).toBe('12 years')
  })

  it('writes the current mileage', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })

    fireEvent.change(numberInput(), { target: { value: '46000' } })

    expect(calculator().state.vehicleMileage).toBe('46000')
  })

  it('shows the estimate the depreciation curve actually produces', () => {
    const term = TERM_RANGES.pcp.min
    renderStep({ vehicleMethod: 'pcp', term, vehicleAge: 3, vehicleMileage: '30000', annualMiles: '12000' })

    const expected = estimateBalloon({
      price: Number(PRICE),
      ageYears: 3,
      currentMileage: 30000,
      termMonths: term,
      annualMiles: 12000,
    })

    expect(screen.getByText(fmt(expected))).toBeTruthy()
    // The assumption behind the figure is stated, and sourced.
    expect(screen.getByText(/12,000 miles/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /How we estimate this/ }).getAttribute('href')).toBe('/methodology/vehicle/')
  })

  it('falls back to the UK average when no annual mileage is given', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min, annualMiles: '' })

    expect(screen.getByText(new RegExp(`${UK_AVERAGE_ANNUAL_MILES.toLocaleString('en-GB')} miles`))).toBeTruthy()
  })

  it('asks for the price instead of estimating against nothing', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min, itemPrice: '' })

    expect(screen.getByText(/Add the car's price in the previous step and we'll estimate the final payment/)).toBeTruthy()
  })
})

describe('VehiclePurchaseStep Enter to advance', () => {
  afterEach(() => {
    cleanup()
    advanced.length = 0
  })

  it('advances from the quoted-balloon field', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min, balloonMode: 'known' })

    fireEvent.keyDown(numberInput(), { key: 'Enter' })

    expect(advanced).toEqual([STEP_INDEX + 1])
  })

  it('advances from the mileage field', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })

    fireEvent.keyDown(numberInput(), { key: 'Enter' })

    expect(advanced).toEqual([STEP_INDEX + 1])
  })

  it('ignores every other key', () => {
    renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })

    fireEvent.keyDown(numberInput(), { key: 'Tab' })
    fireEvent.keyDown(numberInput(), { key: '5' })

    expect(advanced).toEqual([])
  })
  // #282: the "The final payment (balloon / GMFV)" heading was a sibling <div>
  // with nothing tying it to the two buttons below it. Naming it from that
  // heading has to leave the InfoHint's "?" out — its aria-label is the whole
  // hint, which #201 hit for the VED and transport fields.
  describe('the balloon-mode group (#282)', () => {
    const GROUP_NAME = 'The final payment (balloon / GMFV)'

    it('names the group from its visible heading, without the hint text', () => {
      renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })

      const group = screen.getByRole('group', { name: GROUP_NAME })
      // Named by reference to the heading, not a duplicated string.
      expect(group.getAttribute('aria-labelledby')).not.toBeNull()
      expect(group.hasAttribute('aria-label')).toBe(false)
      // The exact-name query above already proves the hint isn't in the name;
      // this pins that the hint is still on the page to have been excluded.
      expect(screen.getByRole('button', { name: /the lender guarantees the car/ })).toBeTruthy()
    })

    it.each([
      ['the estimate', 'estimate'],
      ['a quote', 'known'],
    ] as const)('keeps the group name with %s selected', (_case, balloonMode) => {
      renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min, balloonMode })

      expect(screen.getByRole('group', { name: GROUP_NAME })).toBeTruthy()
    })

    it('shows the group for PCP only, and names it again after switching away and back', () => {
      renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })
      expect(screen.getByRole('group', { name: GROUP_NAME })).toBeTruthy()

      fireEvent.click(methodChip('Hire purchase'))
      expect(screen.queryByRole('group', { name: GROUP_NAME })).toBeNull()

      fireEvent.click(methodChip('PCP'))
      expect(screen.getByRole('group', { name: GROUP_NAME })).toBeTruthy()
    })

    it('leaves no group on the step unnamed', () => {
      renderStep({ vehicleMethod: 'pcp', term: TERM_RANGES.pcp.min })

      const groups = screen.getAllByRole('group')
      expect(groups.length).toBeGreaterThan(0)
      for (const group of groups) {
        expect(group.hasAttribute('aria-label') || group.hasAttribute('aria-labelledby')).toBe(true)
      }
    })
  })
})

// #339: the four chips used to sit in a row that couldn't wrap, which ran past
// the card at 320px. They now wrap a pair at a time. The layout itself is
// measured in e2e/vehicle-method-chips-narrow-viewport.spec.ts; this pins the
// styles that make it, so a refactor can't silently drop them.
describe('VehiclePurchaseStep method chips', () => {
  afterEach(cleanup)

  it('wraps the row, a pair of chips at a time, in the same order as before', () => {
    renderStep()
    const pairs = ['PCP', 'Bank loan'].map((label) => methodChip(label).parentElement as HTMLElement)
    const row = pairs[0].parentElement as HTMLElement

    expect(row.style.display).toBe('flex')
    expect(row.style.flexWrap).toBe('wrap')
    expect(row.style.gap).toBe('8px')
    expect(pairs[1].parentElement).toBe(row)
    for (const pair of pairs) {
      expect(pair.style.display).toBe('flex')
      expect(pair.style.gap).toBe('8px')
      expect(pair.style.flex).toBe('1 1 120px')
    }
    expect([...pairs[0].children].map((chip) => chip.textContent)).toEqual(['Cash', 'PCP'])
    expect([...pairs[1].children].map((chip) => chip.textContent)).toEqual(['Hire purchase', 'Bank loan'])
  })
})

it('takes its tile padding from the properties that tighten on a phone (#316)', () => {
  renderStep()
  expect(tilePadding()).toBe('var(--tile-padding-y, 40px) var(--tile-padding-x, 44px)')
})
