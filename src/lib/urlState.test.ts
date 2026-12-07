import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { buildShareParams, hydrateStateFromUrl, startOverUrl, STRING_FIELDS } from './urlState'
import { DEFAULT_STATE } from '../state/defaults'
import { payProfileOf, takeHomeFor, OFFERED_PENSION_ARRANGEMENTS, STUDENT_LOAN_PLANS } from './payProfile'
import { monthlyTakeHomeFromGross } from './salary'
import { CURRENT_TAX_YEAR } from './taxYears'
import { ITEM_NAME_MAX_LENGTH, MONEY_MAX } from './fields'
import { addMonths, goalMonthsCeiling, monthYearFromMonths } from './calculations'
import { TERM_RANGES, deriveVehicleResult } from './vehicle'
import { GOALS } from './goals'
import { seedFromGoal } from './goalSeed'
import { deriveResult } from './derive'
import * as sliderRanges from './sliderRanges'
import {
  APR_RANGE,
  COVER_MONTHS_RANGE,
  FINANCE_TERM_RANGE,
  PENSION_PERCENT_RANGE,
  SAVE_RATE_RANGE,
  SAVINGS_INTEREST_RANGE,
  VEHICLE_AGE_RANGE,
  type SliderRange,
} from './sliderRanges'

describe('hydrateStateFromUrl', () => {
  it('returns the defaults untouched when neither goalId nor itemPrice is present', () => {
    expect(hydrateStateFromUrl('')).toEqual(DEFAULT_STATE)
    expect(hydrateStateFromUrl('?mode=monthly&takeHome=2000')).toEqual(DEFAULT_STATE)
  })

  it('hydrates every shared field when itemPrice is present', () => {
    const search =
      '?goalId=big&mode=monthly&saveFlavor=goal&itemName=New+sofa&itemPrice=1200&takeHome=2000' +
      '&housing=500&utilities=100&groceries=300&transport=150&debts=50&savings=200' +
      '&rate=40&growth=5&goalMonths=18&term=24&coverMonths=9'

    const state = hydrateStateFromUrl(search)

    expect(state.goalId).toBe('big')
    expect(state.mode).toBe('monthly')
    expect(state.saveFlavor).toBe('goal')
    expect(state.itemName).toBe('New sofa')
    expect(state.itemPrice).toBe('1200')
    expect(state.takeHome).toBe('2000')
    expect(state.housing).toBe('500')
    expect(state.utilities).toBe('100')
    expect(state.groceries).toBe('300')
    expect(state.transport).toBe('150')
    expect(state.debts).toBe('50')
    expect(state.savings).toBe('200')
    expect(state.rate).toBe(40)
    expect(state.growth).toBe(5)
    expect(state.goalMonths).toBe(18)
    expect(state.term).toBe(24)
    expect(state.coverMonths).toBe(9)
  })

  it('hydrates a price-less emergency-fund link off goalId alone', () => {
    const state = hydrateStateFromUrl('?goalId=emergency&takeHome=2500&coverMonths=6')
    expect(state.goalId).toBe('emergency')
    expect(state.takeHome).toBe('2500')
    expect(state.coverMonths).toBe(6)
  })

  it('derives the carousel index from the shared goal', () => {
    // 'emergency' is the 3rd goal in carousel order (index 2).
    expect(hydrateStateFromUrl('?goalId=emergency&takeHome=2500').carouselIndex).toBe(2)
    // A bare itemPrice link with no goal keeps the default focus.
    expect(hydrateStateFromUrl('?itemPrice=500').carouselIndex).toBe(DEFAULT_STATE.carouselIndex)
  })

  it('ignores an unknown goalId rather than trusting the query string', () => {
    const state = hydrateStateFromUrl('?goalId=not-a-goal&itemPrice=500')
    expect(state.goalId).toBe(DEFAULT_STATE.goalId)
    expect(state.carouselIndex).toBe(DEFAULT_STATE.carouselIndex)
  })

  it('falls back to defaults for an invalid mode or saveFlavor rather than trusting the query string', () => {
    const state = hydrateStateFromUrl('?itemPrice=500&mode=not-a-mode&saveFlavor=not-a-flavor')
    expect(state.mode).toBe(DEFAULT_STATE.mode)
    expect(state.saveFlavor).toBe(DEFAULT_STATE.saveFlavor)
  })

  it('falls back to default numbers for non-numeric values', () => {
    const state = hydrateStateFromUrl('?itemPrice=500&rate=not-a-number&term=also-not-a-number')
    expect(state.rate).toBe(DEFAULT_STATE.rate)
    expect(state.term).toBe(DEFAULT_STATE.term)
  })

  it('clamps out-of-range numbers to the UI bounds rather than trusting the query string', () => {
    const state = hydrateStateFromUrl('?itemPrice=500&rate=250&growth=-4&goalMonths=0&term=999&coverMonths=50&vehicleAge=99')
    expect(state.rate).toBe(100)
    expect(state.growth).toBe(0)
    expect(state.goalMonths).toBe(1)
    expect(state.term).toBe(60) // no vehicle goal in the link -> the standard sliders' max
    expect(state.coverMonths).toBe(12)
    expect(state.vehicleAge).toBe(VEHICLE_AGE_RANGE.max) // the car-age slider's own max, with no headroom past it
  })

  it("holds growth to the slider the link's flow shows: savings interest when saving, APR when financing", () => {
    // Savings interest stops lower than the APR slider, and before the ranges
    // were shared a saving link could carry 25%, which its slider can't show.
    expect(hydrateStateFromUrl('?goalId=big&mode=save&itemPrice=900&growth=25').growth).toBe(SAVINGS_INTEREST_RANGE.max)
    expect(hydrateStateFromUrl('?goalId=emergency&mode=save&growth=25').growth).toBe(SAVINGS_INTEREST_RANGE.max)
    // Financing, the same 25% is a legitimate APR.
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&growth=25').growth).toBe(25)
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&growth=99').growth).toBe(APR_RANGE.max)
    // The vehicle flow is always financing, so a car link's growth is an APR
    // even if the link claims to be saving.
    expect(hydrateStateFromUrl('?goalId=car&mode=save&itemPrice=9000&vehicleMethod=hp&growth=25').growth).toBe(25)
  })

  it('allows terms up to 84 months only for vehicle links — the bank-loan slider is the only UI that goes there', () => {
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=loan&itemPrice=15000&term=84').term).toBe(84)
    expect(hydrateStateFromUrl('?goalId=big&itemPrice=15000&term=84').term).toBe(60)
  })

  it('falls back to default enums for an invalid vehicle method or balloon mode', () => {
    const state = hydrateStateFromUrl('?itemPrice=500&vehicleMethod=lease&balloonMode=magic')
    expect(state.vehicleMethod).toBe(DEFAULT_STATE.vehicleMethod)
    expect(state.balloonMode).toBe(DEFAULT_STATE.balloonMode)
  })

  it('leaves fields missing from the query string at their defaults', () => {
    const state = hydrateStateFromUrl('?itemPrice=500')
    expect(state.itemPrice).toBe('500')
    expect(state.takeHome).toBe(DEFAULT_STATE.takeHome)
    expect(state.rate).toBe(DEFAULT_STATE.rate)
  })
})

/**
 * One row per slider a shared link can set: the query parameter, a link that
 * shows that slider, and the range in sliderRanges.ts it's held to. `growth`
 * appears twice because it drives two sliders, picked by the link's mode. The
 * vehicle flow's per-method terms have their own block further down.
 */
const SLIDER_LINKS = [
  { param: 'rate', range: SAVE_RATE_RANGE, link: '?goalId=big&mode=save&itemPrice=900' },
  { param: 'growth', range: SAVINGS_INTEREST_RANGE, link: '?goalId=big&mode=save&itemPrice=900' },
  { param: 'growth', range: APR_RANGE, link: '?goalId=big&mode=monthly&itemPrice=900' },
  { param: 'term', range: FINANCE_TERM_RANGE, link: '?goalId=big&mode=monthly&itemPrice=900' },
  { param: 'coverMonths', range: COVER_MONTHS_RANGE, link: '?goalId=emergency&mode=save' },
  { param: 'vehicleAge', range: VEHICLE_AGE_RANGE, link: '?goalId=car&itemPrice=9000' },
  { param: 'pensionPercent', range: PENSION_PERCENT_RANGE, link: '?goalId=big&mode=save&itemPrice=900' },
] as const satisfies readonly { param: keyof typeof DEFAULT_STATE; range: SliderRange; link: string }[]

/** Each row with the name its range is exported under, for the test titles. */
const SLIDER_ROWS = SLIDER_LINKS.map((row) => ({
  ...row,
  name: Object.entries(sliderRanges).find(([, range]) => range === row.range)?.[0] ?? 'an unexported range',
}))

describe("hydrateStateFromUrl — each slider's bounds", () => {
  // The clamps and the sliders read the same ranges, so a link can never load
  // a value its slider couldn't show. One step past an end is the closest a
  // hand-edited link can get to slipping through. For `growth` when saving and
  // for `term`, it lands inside the wider first clamp and is only caught by
  // the narrowing to the link's own slider.

  it('has a row for every range sliderRanges.ts exports, so a new slider is not left unchecked', () => {
    const unchecked = Object.entries(sliderRanges).filter(([, range]) => !SLIDER_LINKS.some((row) => row.range === range))
    expect(unchecked.map(([name]) => name)).toEqual([])
  })

  it.each(SLIDER_ROWS)('keeps $param at both ends of $name', ({ param, range, link }) => {
    const { min, max } = range
    expect(hydrateStateFromUrl(`${link}&${param}=${min}`)[param]).toBe(min)
    expect(hydrateStateFromUrl(`${link}&${param}=${max}`)[param]).toBe(max)
  })

  it.each(SLIDER_ROWS)('pulls $param one step past either end of $name back to that end', ({ param, range, link }) => {
    const { min, max, step } = range
    expect(hydrateStateFromUrl(`${link}&${param}=${min - step}`)[param]).toBe(min)
    expect(hydrateStateFromUrl(`${link}&${param}=${max + step}`)[param]).toBe(max)
  })

  it.each(SLIDER_ROWS)('falls back to the default $param, inside $name, for a value that is not a number', ({ param, range, link }) => {
    const { min, max } = range
    const fallback = DEFAULT_STATE[param]
    expect(fallback).toBeGreaterThanOrEqual(min)
    expect(fallback).toBeLessThanOrEqual(max)
    expect(hydrateStateFromUrl(`${link}&${param}=lots`)[param]).toBe(fallback)
  })
})

/**
 * One row per numeric shared field: the grid a hydrated value has to land on,
 * and a link whose goal and mode make that the active control. `goalMonths`
 * has no slider — the goal-date field produces it — so its grid is what that
 * field can express: next month at the floor, December 9999 at the ceiling
 * (#336), in whole months.
 */
const SNAP_GRIDS = [
  { param: 'rate', grid: SAVE_RATE_RANGE, link: '?goalId=big&mode=save&itemPrice=900' },
  { param: 'growth', grid: APR_RANGE, link: '?goalId=big&mode=monthly&itemPrice=900' },
  { param: 'goalMonths', grid: { min: 1, max: goalMonthsCeiling(), step: 1 }, link: '?goalId=big&mode=save&saveFlavor=goal&itemPrice=900' },
  { param: 'term', grid: FINANCE_TERM_RANGE, link: '?goalId=big&mode=monthly&itemPrice=900' },
  { param: 'coverMonths', grid: COVER_MONTHS_RANGE, link: '?goalId=emergency&mode=save' },
  { param: 'vehicleAge', grid: VEHICLE_AGE_RANGE, link: '?goalId=car&itemPrice=9000' },
  { param: 'pensionPercent', grid: PENSION_PERCENT_RANGE, link: '?goalId=big&mode=save&itemPrice=900' },
] as const satisfies readonly { param: keyof typeof DEFAULT_STATE; grid: SliderRange; link: string }[]

/** True when `value` sits a whole number of `step`s above `min`, allowing for floating-point slack. */
function isOnStep(value: number, { min, step }: Pick<SliderRange, 'min' | 'step'>): boolean {
  const steps = (value - min) / step
  return Math.abs(steps - Math.round(steps)) < 1e-9
}

describe("hydrateStateFromUrl — each slider's steps", () => {
  // #319: clamping alone let a link carry a value *between* the slider's
  // steps. The browser pins the thumb to the nearest step, so the control
  // showed 5% while the label beside it and the result's maths used
  // 5.1234567%, and a fractional `term` was fed into the payment maths as a
  // deal no lender offers. Same rule as #126/#127, one level finer: a shared
  // link must never carry a value the inputs themselves could not produce.

  it('gives every numeric shared field a row, so a new one is not left unchecked', () => {
    // Mirrors the SLIDER_LINKS completeness check above, from the other side.
    // `activeIndex` and `carouselIndex` are the two numbers in state that
    // deliberately don't round-trip: both are re-derived on load, so they
    // never arrive from a link and have no grid to be held to.
    const derivedOnLoad = new Set(['activeIndex', 'carouselIndex'])
    const shared = (Object.keys(DEFAULT_STATE) as (keyof typeof DEFAULT_STATE)[]).filter(
      (key) => typeof DEFAULT_STATE[key] === 'number' && !derivedOnLoad.has(key),
    )
    expect(shared.toSorted()).toEqual(SNAP_GRIDS.map((row) => row.param).toSorted())

    // And none of them is serialised as a string field, which would bypass the grid entirely.
    for (const key of shared) expect(STRING_FIELDS).not.toContain(key)
  })

  it.each(SNAP_GRIDS)('lands $param on its own grid and inside its bounds, whatever a link carries', ({ param, grid, link }) => {
    // A spread of off-step, out-of-range and awkward values in one sweep.
    for (const raw of ['0.3', '0.6', '1.1', '3.14159', '5.1234567', '12.5', '13.37', '49.9', '-5', '999', '1e-9', '5e0']) {
      const value = hydrateStateFromUrl(`${link}&${param}=${raw}`)[param]
      expect(value).toBeGreaterThanOrEqual(grid.min)
      expect(value).toBeLessThanOrEqual(grid.max)
      expect(isOnStep(value, grid)).toBe(true)
    }
  })

  it('rounds an off-step value to the nearest step, down or up', () => {
    const pension = '?goalId=big&mode=save&itemPrice=900&pensionPercent='
    expect(hydrateStateFromUrl(`${pension}5.1`).pensionPercent).toBe(5)
    expect(hydrateStateFromUrl(`${pension}5.4`).pensionPercent).toBe(5.5)
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&term=13.6').term).toBe(14)
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&term=13.37').term).toBe(13)
  })

  it('rounds an exact midpoint upward, away from zero', () => {
    // Math.round's own tie-break, kept rather than fought: 5.25 is equally far
    // from 5 and 5.5, and rounding up matches what `<input type=range>` does
    // when the same value is assigned to it.
    expect(hydrateStateFromUrl('?goalId=big&mode=save&itemPrice=900&pensionPercent=5.25').pensionPercent).toBe(5.5)
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&term=13.5').term).toBe(14)
  })

  it.each(SNAP_GRIDS)('leaves an already-on-step $param exactly as the link wrote it', ({ param, grid, link }) => {
    const onStep = Number((grid.min + 4 * grid.step).toFixed(2))
    expect(hydrateStateFromUrl(`${link}&${param}=${onStep}`)[param]).toBe(onStep)
  })

  it('keeps a value that rounds past an end inside the range', () => {
    const pension = '?goalId=big&mode=save&itemPrice=900&pensionPercent='
    // 49.9 is nearer 50 than 49.5, and 50 is the maximum — so it may round up to it, but no further.
    expect(hydrateStateFromUrl(`${pension}49.9`).pensionPercent).toBe(PENSION_PERCENT_RANGE.max)
    expect(hydrateStateFromUrl(`${pension}50.2`).pensionPercent).toBe(PENSION_PERCENT_RANGE.max)
    // 0.3 is below the 0.5 floor; clamping comes first, so it can only land on it.
    expect(hydrateStateFromUrl(`${pension}0.3`).pensionPercent).toBe(PENSION_PERCENT_RANGE.min)
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&term=0.6').term).toBe(FINANCE_TERM_RANGE.min)
  })

  it('snaps without leaving floating-point artefacts behind', () => {
    // A decimal step can drift in binary floating point (`0.1 * 3` is
    // 0.30000000000000004), and an artefact would reach the caption and the
    // result as such. Today's 0.5 steps are exact, so this pins the outcome
    // rather than the rounding: toBe, not toBeCloseTo, is the point.
    expect(hydrateStateFromUrl('?goalId=big&mode=save&itemPrice=900&pensionPercent=5.4').pensionPercent).toBe(5.5)
    expect(hydrateStateFromUrl('?goalId=big&mode=save&itemPrice=900&pensionPercent=0.4').pensionPercent).toBe(0.5)
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&growth=10.3').growth).toBe(10.5)
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&growth=0.26').growth).toBe(0.5)
  })

  it('leaves the existing handling of unusable values untouched', () => {
    const link = '?goalId=big&mode=save&itemPrice=900&pensionPercent='
    // NaN and Infinity are not finite, so the field keeps its default — as before snapping.
    expect(hydrateStateFromUrl(`${link}NaN`).pensionPercent).toBe(DEFAULT_STATE.pensionPercent)
    expect(hydrateStateFromUrl(`${link}Infinity`).pensionPercent).toBe(DEFAULT_STATE.pensionPercent)
    expect(hydrateStateFromUrl(`${link}lots`).pensionPercent).toBe(DEFAULT_STATE.pensionPercent)
    // An empty value used to parse as a finite 0 and clamp up to the floor;
    // since #337 it falls back to the default like the enum and money params.
    // A vanishingly small *figure* still clamps to the floor — it names a
    // number, it is just below the range.
    expect(hydrateStateFromUrl(`${link}`).pensionPercent).toBe(DEFAULT_STATE.pensionPercent)
    expect(hydrateStateFromUrl(`${link}1e-9`).pensionPercent).toBe(PENSION_PERCENT_RANGE.min)
    // Scientific notation that names an on-step value is honoured as written.
    expect(hydrateStateFromUrl(`${link}5e0`).pensionPercent).toBe(5)
  })

  it('keeps a vehicle term on-step through the per-method re-clamp', () => {
    // The method's own TERM_RANGES narrowing runs after the snap, so this
    // proves the second clamp can't knock the value back off its step.
    for (const [raw, expected] of [
      ['13.37', 13],
      ['50.4', TERM_RANGES.pcp.max], // snaps to 50, then the PCP ceiling of 48
      ['11.6', TERM_RANGES.pcp.min], // snaps to 12, which is the PCP floor
      ['11.2', TERM_RANGES.pcp.min], // snaps to 11, which the floor lifts to 12
    ] as const) {
      const term = hydrateStateFromUrl(`?goalId=car&vehicleMethod=pcp&itemPrice=15000&term=${raw}`).term
      expect(term).toBe(expected)
      expect(isOnStep(term, FINANCE_TERM_RANGE)).toBe(true)
    }
  })

  // The other half of the rule: snapping must never touch a legitimate link.
  // Every value the sliders can actually produce has to survive a full
  // "Copy result link" round-trip byte for byte.
  it.each(SLIDER_ROWS)('never alters any on-step $param that $name can produce', ({ param, range, link }) => {
    const { min, max, step } = range
    for (let value = min; value <= max; value = Number((value + step).toFixed(4))) {
      // buildShareParams supplies the whole state exactly as "Copy result
      // link" would; the row's link overrides the goal and mode that make
      // this the active slider.
      const params = buildShareParams({ ...DEFAULT_STATE, [param]: value })
      for (const [key, carried] of new URLSearchParams(link.slice(1))) params.set(key, carried)
      expect(hydrateStateFromUrl(`?${params.toString()}`)[param]).toBe(value)
    }
  })

  it('never alters a whole number of goalMonths that the goal-date field can show', () => {
    for (const months of [1, 2, 6, 12, 18, 24, 60, 120, 600]) {
      const params = buildShareParams({ ...DEFAULT_STATE, goalId: 'big', saveFlavor: 'goal', goalMonths: months })
      expect(hydrateStateFromUrl(`?${params.toString()}`).goalMonths).toBe(months)
    }
  })

  it('keeps savings growth on-step through the SAVINGS_INTEREST_RANGE re-clamp', () => {
    const link = '?goalId=big&mode=save&itemPrice=900&growth='
    expect(hydrateStateFromUrl(`${link}3.14159`).growth).toBe(3)
    expect(hydrateStateFromUrl(`${link}3.3`).growth).toBe(3.5)
    // Snaps to 25.5 on the wider APR grid, then the savings ceiling takes it to 20 — still on-step.
    const capped = hydrateStateFromUrl(`${link}25.3`).growth
    expect(capped).toBe(SAVINGS_INTEREST_RANGE.max)
    expect(isOnStep(capped, SAVINGS_INTEREST_RANGE)).toBe(true)
  })
})

describe('hydrateStateFromUrl — a goal without the mode toggle keeps its own mode (#342)', () => {
  // The emergency fund has `allowModeToggle: false`, so the UI can never put
  // it in `monthly`. A link could, and then nothing clamped or re-routed it:
  // `deriveResult` fell through to the finance formula and the save-mode
  // `growth` clamp was skipped, so a 30% "savings interest" came through too.

  /** The repro link from the issue. */
  const EMERGENCY_FINANCE_LINK =
    '?goalId=emergency&takeHome=2500&housing=1000&coverMonths=3&term=12&saveFlavor=duration&rate=25&mode=monthly&growth=30'

  it('forces the emergency fund back to save mode', () => {
    expect(hydrateStateFromUrl(EMERGENCY_FINANCE_LINK).mode).toBe('save')
  })

  it('then applies the save-mode growth clamp the finance mode had skipped', () => {
    // 30% is a legitimate APR but above the savings-interest slider's 20% max,
    // and that clamp only runs in save mode — so this is the fix's knock-on.
    const state = hydrateStateFromUrl(EMERGENCY_FINANCE_LINK)
    expect(state.growth).toBe(SAVINGS_INTEREST_RANGE.max)
    expect(state.growth).toBeLessThanOrEqual(SAVINGS_INTEREST_RANGE.max)
    expect(state.growth).toBeGreaterThanOrEqual(SAVINGS_INTEREST_RANGE.min)
  })

  it('forces the vehicle goal to its own default mode too, for the same reason', () => {
    // The other goal with no toggle, and the opposite default: its purchase
    // step asks "how are you paying?", so `save` is just as unreachable there.
    expect(hydrateStateFromUrl('?goalId=car&itemPrice=15000&mode=save').mode).toBe('monthly')
  })

  it('leaves the mode alone on a link to a disabled "soon" goal, which is ignored altogether', () => {
    // The mortgage goal has no toggle and defaults to monthly, but a link to it
    // falls back to the goal picker, so its default must not override the
    // link's own mode.
    const state = hydrateStateFromUrl('?goalId=mortgage&itemPrice=900&mode=save')
    expect(state.goalId).toBe(DEFAULT_STATE.goalId)
    expect(state.mode).toBe('save')
  })

  it.each([
    ['a missing mode param', '?goalId=emergency&takeHome=2500'],
    ['an invalid mode value', '?goalId=emergency&takeHome=2500&mode=sideways'],
    ['mode=save, already correct', '?goalId=emergency&takeHome=2500&mode=save'],
  ])('leaves the emergency fund in save mode for %s', (_label, link) => {
    expect(hydrateStateFromUrl(link).mode).toBe('save')
  })

  it('still honours mode=monthly for a goal that does allow the toggle', () => {
    // The regression guard: the rule is per goal, not global.
    for (const goalId of ['holiday', 'luxury', 'big']) {
      expect(hydrateStateFromUrl(`?goalId=${goalId}&itemPrice=900&mode=monthly`).mode).toBe('monthly')
      expect(hydrateStateFromUrl(`?goalId=${goalId}&itemPrice=900&mode=save`).mode).toBe('save')
    }
  })

  it('keeps an APR above the savings max on a finance link that is allowed to be one', () => {
    // The flip side of the growth clamp: 30% is fine as an APR, and forcing
    // the fund to save mode must not have narrowed the real finance flows.
    expect(hydrateStateFromUrl('?goalId=big&itemPrice=900&mode=monthly&growth=30').growth).toBe(30)
  })

  it('holds a hostile term on an emergency link to the standard finance ceiling', () => {
    // The emergency flow shows no term slider at all, so nothing narrows it
    // further — but the generic NUMBER_FIELDS cap still applies, and nothing
    // downstream reads it once the fund is back on a saving branch.
    const state = hydrateStateFromUrl('?goalId=emergency&takeHome=2500&mode=monthly&term=999')
    expect(state.mode).toBe('save')
    expect(state.term).toBe(FINANCE_TERM_RANGE.max)
  })
})

describe('hydrateStateFromUrl — a numeric param that names no figure (#337)', () => {
  // `Number('')` and `Number('   ')` are 0, not NaN, so a truncated or
  // hand-edited link used to clamp *up* to the slider's minimum: a 1-month
  // cushion, a 1% saving rate, a 1-month term. The enum and money params
  // already fall back to the default; these now do too.

  it.each(SNAP_GRIDS)('falls $param back to its default when the param is blank, not to the slider floor', ({ param, link }) => {
    const fallback = hydrateStateFromUrl(link)[param] // the key absent altogether — unchanged behaviour
    expect(fallback).toBe(DEFAULT_STATE[param])

    for (const blank of ['', '%20%20', '+', '%09', '%0A%20']) {
      expect(hydrateStateFromUrl(`${link}&${param}=${blank}`)[param]).toBe(fallback)
    }
  })

  it.each(SNAP_GRIDS)('still reads an explicit 0 or a negative $param as a figure and clamps it to the floor', ({ param, grid, link }) => {
    // The point of the fix is to tell "no value given" from "a value out of
    // range". A real 0 must not be swallowed with the blanks.
    for (const raw of ['0', '-0', '-5', '-999', '0.0']) {
      expect(hydrateStateFromUrl(`${link}&${param}=${raw}`)[param]).toBe(grid.min)
    }
  })

  it.each(SNAP_GRIDS)('trims surrounding whitespace off an otherwise valid $param', ({ param, grid, link }) => {
    // `?term=%2012%20` plainly means 12, and `Number()` already trimmed it —
    // the trim now happens explicitly, before the blank check.
    const onStep = Number((grid.min + 2 * grid.step).toFixed(2))
    expect(hydrateStateFromUrl(`${link}&${param}=%20${onStep}%20`)[param]).toBe(onStep)
    expect(hydrateStateFromUrl(`${link}&${param}=%0A${onStep}%09`)[param]).toBe(onStep)
  })

  it.each(SNAP_GRIDS)('refuses a $param written in a form no slider value can take', ({ param, link }) => {
    // `Number('0x10')` is 16 and `Number('1_000')` is NaN; `'Infinity'` and
    // `'1e999'` are not finite. All four fall back to the default rather than
    // loading a figure the control could not have produced.
    for (const raw of ['0x10', '0b11', '1_000', 'Infinity', '-Infinity', '1e999', 'NaN', '12px', '1,200', '5.']) {
      expect(hydrateStateFromUrl(`${link}&${param}=${raw}`)[param]).toBe(DEFAULT_STATE[param])
    }
  })

  it('keeps a sign, an exponent or a bare leading point, each of which names a figure', () => {
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&term=%2B24').term).toBe(24)
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&term=2.4e1').term).toBe(24)
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=900&growth=.5').growth).toBe(0.5)
  })

  it("lands a blank vehicle term on the method default, inside that method's own range", () => {
    // `term` is the one numeric field whose range is narrowed after hydration,
    // so a blank one has to come out inside TERM_RANGES[method] too.
    for (const method of ['pcp', 'hp', 'loan'] as const) {
      const state = hydrateStateFromUrl(`?goalId=car&vehicleMethod=${method}&itemPrice=15000&term=`)
      expect(state.term).toBe(DEFAULT_STATE.term)
      expect(state.term).toBeGreaterThanOrEqual(TERM_RANGES[method].min)
      expect(state.term).toBeLessThanOrEqual(TERM_RANGES[method].max)
    }
  })

  it('leaves the rest of a link intact when one numeric param is blank', () => {
    // The repro from #337, with the money fields alongside: only the blank
    // keys fall back, and nothing else is disturbed.
    const state = hydrateStateFromUrl('?goalId=emergency&takeHome=2500&housing=800&coverMonths=&rate=&goalMonths=&term=')
    expect(state.coverMonths).toBe(DEFAULT_STATE.coverMonths) // 3, not 1
    expect(state.rate).toBe(DEFAULT_STATE.rate) // 25, not 1
    expect(state.goalMonths).toBe(DEFAULT_STATE.goalMonths) // 12, not 1
    expect(state.term).toBe(DEFAULT_STATE.term) // 12, not 1
    expect(state.goalId).toBe('emergency')
    expect(state.takeHome).toBe('2500')
    expect(state.housing).toBe('800')
  })
})

describe('hydrateStateFromUrl — goalMonths cannot outrun the goal-date field (#336)', () => {
  // `goalMonths` had a floor of 1 and no ceiling, on the belief that the
  // goal-date field accepts any future date. It doesn't: MonthYearInput takes
  // a 7-character MM-YYYY, so December 9999 is as far as it goes. Past about
  // 3.3 million months the underlying Date overflows and the result read
  // "To have £1,000 by Invalid Date"; well before that the figure names a
  // year the field could not show.

  // A fixed clock, because the ceiling is counted from the current month.
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 6, 15)) // 15 July 2026
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const LINK = '?goalId=holiday&mode=save&saveFlavor=goal&itemPrice=1000&takeHome=2000&goalMonths='

  const goalMonthsFrom = (raw: string) => hydrateStateFromUrl(`${LINK}${raw}`).goalMonths

  it('keeps the ceiling itself — December 9999, the last month the field can express', () => {
    const ceiling = goalMonthsCeiling()
    expect(goalMonthsFrom(String(ceiling))).toBe(ceiling)
    expect(monthYearFromMonths(ceiling)).toBe('12-9999')
    expect(addMonths(ceiling)).toBe('December 9999')
  })

  it.each([
    ['one past the ceiling', () => String(goalMonthsCeiling() + 1)],
    ['the 1e5 from the issue, whose date reads 03-10360', () => '1e5'],
    ['the 1e7 from the repro link', () => '1e7'],
    ['1e308', () => '1e308'],
  ])('clamps %s down to the ceiling', (_label, raw) => {
    // Clamped, not defaulted: the value names a real figure, it is just past
    // the end of the range, which is what the clamp is for.
    expect(goalMonthsFrom(raw())).toBe(goalMonthsCeiling())
  })

  it.each(['Infinity', '-Infinity', 'NaN'])('falls %s back to the default, as before', (raw) => {
    // Not finite, so it never names a figure to clamp — unchanged behaviour.
    expect(goalMonthsFrom(raw)).toBe(DEFAULT_STATE.goalMonths)
  })

  it.each(['0', '-1', '-999'])('still lifts %s to the floor of 1, as before', (raw) => {
    expect(goalMonthsFrom(raw)).toBe(1)
  })

  it('leaves a normal value such as 12 exactly as written', () => {
    expect(goalMonthsFrom('12')).toBe(12)
    expect(addMonths(12)).toBe('July 2027')
  })

  it('never hydrates a goalMonths that the date helpers cannot render', () => {
    // The general rule, stated over the awkward values in one sweep rather
    // than one date at a time: whatever a link carries, the result's
    // "To have £X by …" line and the goal-date field both get a real date.
    const raws = [
      '1',
      '12',
      '600',
      '3300000',
      '1e5',
      '1e7',
      '1e21',
      '1e308',
      '95677',
      '99999999',
      String(goalMonthsCeiling()),
      String(goalMonthsCeiling() + 1),
      '0',
      '-5',
      'NaN',
      'Infinity',
      '',
      'lots',
    ]

    for (const raw of raws) {
      const { goalMonths } = hydrateStateFromUrl(`${LINK}${raw}`)
      expect(Number.isInteger(goalMonths), `${raw} hydrated to ${goalMonths}`).toBe(true)
      expect(goalMonths).toBeGreaterThanOrEqual(1)
      expect(goalMonths).toBeLessThanOrEqual(goalMonthsCeiling())
      expect(addMonths(goalMonths), `addMonths for ${raw}`).not.toContain('Invalid Date')
      expect(addMonths(goalMonths), `addMonths for ${raw}`).not.toContain('NaN')
      // The field has to be able to show it too: a complete MM-YYYY with a
      // four-digit year, which is the shape MonthYearInput holds.
      expect(monthYearFromMonths(goalMonths), `monthYearFromMonths for ${raw}`).toMatch(/^(0[1-9]|1[0-2])-\d{4}$/)
    }
  })

  it.each([
    ['December', new Date(2026, 11, 20), 95676], // (9999 - 2026) * 12 + (12 - 12)
    ['January', new Date(2027, 0, 5), 95675], // (9999 - 2027) * 12 + (12 - 1) — one month nearer
  ])('recomputes the ceiling across a %s clock change rather than freezing it', (_label, now, expected) => {
    // The ceiling counts from the current month, so it falls by one each month.
    // Frozen at import, a tab left open over New Year would hold the old one.
    vi.setSystemTime(now)
    expect(goalMonthsCeiling()).toBe(expected)
    expect(goalMonthsFrom('1e7')).toBe(expected)
    expect(monthYearFromMonths(goalMonthsFrom('1e7'))).toBe('12-9999')
  })

  it('leaves links for in-range goal dates unchanged through a full round-trip', () => {
    for (const months of [1, 2, 12, 36, 600, 95676, goalMonthsCeiling()]) {
      const params = buildShareParams({ ...DEFAULT_STATE, goalId: 'big', saveFlavor: 'goal', goalMonths: months })
      expect(hydrateStateFromUrl(`?${params.toString()}`).goalMonths).toBe(months)
    }
  })
})

describe('buildShareParams', () => {
  it('round-trips a full state back through hydrateStateFromUrl', () => {
    const shared = {
      ...DEFAULT_STATE,
      goalId: 'big',
      carouselIndex: 4,
      mode: 'monthly',
      saveFlavor: 'goal',
      rateMode: 'amount',
      itemName: 'New kitchen',
      itemPrice: '18000',
      takeHome: '2600',
      housing: '800',
      savings: '3000',
      monthlyAmount: '450',
      rate: 30,
      // On-step for APR_RANGE: the slider moves in 0.5s, so an off-step
      // growth is a value this state could never have held (#319).
      growth: 7.5,
      goalMonths: 24,
      term: 60,
      coverMonths: 4,
    } satisfies typeof DEFAULT_STATE

    const params = buildShareParams(shared)
    const restored = hydrateStateFromUrl(`?${params.toString()}`)

    // Every shared field survives the round-trip; carouselIndex is re-derived
    // from goalId (big -> index 4) rather than serialised.
    expect(restored.goalId).toBe('big')
    expect(restored.carouselIndex).toBe(4)
    expect(restored.mode).toBe('monthly')
    expect(restored.saveFlavor).toBe('goal')
    expect(restored.rateMode).toBe('amount')
    expect(restored.itemName).toBe('New kitchen')
    expect(restored.itemPrice).toBe('18000')
    expect(restored.savings).toBe('3000')
    expect(restored.monthlyAmount).toBe('450')
    expect(restored.growth).toBe(7.5)
    expect(restored.term).toBe(60)
    expect(restored.coverMonths).toBe(4)
  })

  it('omits goalId when no goal has been chosen', () => {
    const params = buildShareParams(DEFAULT_STATE)
    expect(params.has('goalId')).toBe(false)
  })

  it('ignores a link to a "Soon" goal so its disabled flow cannot be reopened', () => {
    // A share link to the not-yet-built Mortgage calculator.
    const restored = hydrateStateFromUrl('?goalId=mortgage&itemPrice=18000')
    expect(restored.goalId).toBeNull()
  })

  it('round-trips a full vehicle-flow state', () => {
    const shared = {
      ...DEFAULT_STATE,
      goalId: 'car',
      itemName: 'VW Golf',
      itemPrice: '22000',
      takeHome: '2600',
      savings: '3000',
      vehicleMethod: 'pcp',
      balloonMode: 'known',
      balloonAmount: '9500',
      vehicleAge: 2,
      vehicleMileage: '18000',
      annualMiles: '10000',
      mpg: '48',
      fuelPencePerLitre: '145',
      maintenanceMonthly: '35',
      insuranceAnnual: '720',
      taxAnnual: '195',
      term: 48,
      growth: 8.5, // on-step for APR_RANGE, as above
    } satisfies typeof DEFAULT_STATE

    const restored = hydrateStateFromUrl(`?${buildShareParams(shared).toString()}`)

    expect(restored.goalId).toBe('car')
    expect(restored.carouselIndex).toBe(0) // car sits first in the carousel
    expect(restored.vehicleMethod).toBe('pcp')
    expect(restored.balloonMode).toBe('known')
    expect(restored.balloonAmount).toBe('9500')
    expect(restored.vehicleAge).toBe(2)
    expect(restored.vehicleMileage).toBe('18000')
    expect(restored.annualMiles).toBe('10000')
    expect(restored.mpg).toBe('48')
    expect(restored.fuelPencePerLitre).toBe('145')
    expect(restored.maintenanceMonthly).toBe('35')
    expect(restored.insuranceAnnual).toBe('720')
    expect(restored.taxAnnual).toBe('195')
    expect(restored.term).toBe(48)
    expect(restored.growth).toBe(8.5)
  })
})

describe('hydrateStateFromUrl — untrusted string fields', () => {
  // The money fields were previously copied out of the query string verbatim,
  // so a link could hold a value the inputs themselves refuse. The nastiest is
  // a negative: MoneyInput clamps those to "0" precisely so the figure on
  // screen can't disagree with the one num() feeds the maths, and a link
  // bypassing that re-opened the divergence #30 closed.

  // Every shared string field except the free-text title holds a money figure.
  const MONEY_FIELDS = STRING_FIELDS.filter((field) => field !== 'itemName')

  it('covers every money field in STRING_FIELDS', () => {
    // Guards the loops below against silently passing on an empty list, and
    // against itemName being dropped from the shared set.
    expect(MONEY_FIELDS.length).toBe(STRING_FIELDS.length - 1)
    expect(MONEY_FIELDS.length).toBeGreaterThan(10)
    expect(STRING_FIELDS).toContain('itemName')
  })

  // Driven off STRING_FIELDS itself, so a newly shared field is covered here
  // the moment it is added rather than quietly skipped.
  // `1e308` and `MONEY_MAX + 1` join the list for #354: a figure that large
  // printed hundreds of digits off the side of the result card, so it is now
  // refused like `1e999` and falls back to the field's default.
  const INVALID = [
    '-500',
    '-0.01',
    '-0',
    'abc',
    '',
    '   ',
    'NaN',
    'Infinity',
    '1e999',
    '+500',
    '0x1F4',
    '500.',
    '1e308',
    String(MONEY_MAX + 1),
  ]

  for (const bad of INVALID) {
    it(`falls back to the default for every money field given ${JSON.stringify(bad)}`, () => {
      // Collected rather than asserted in the loop so a failure names the fields.
      const trusted = MONEY_FIELDS.filter(
        (field) => hydrateStateFromUrl(`?goalId=big&${field}=${encodeURIComponent(bad)}`)[field] !== DEFAULT_STATE[field],
      )
      expect(trusted).toEqual([])
    })
  }

  // MONEY_MAX replaces the 1e308 this list used to carry — the cap itself is
  // the largest figure a link may now hold, and the bound is inclusive.
  const VALID = ['0', '1200', '1200.50', '.5', String(MONEY_MAX), '1e9']

  for (const good of VALID) {
    it(`preserves ${JSON.stringify(good)} unchanged for every money field`, () => {
      const mangled = MONEY_FIELDS.filter(
        (field) => hydrateStateFromUrl(`?goalId=big&${field}=${encodeURIComponent(good)}`)[field] !== good,
      )
      expect(mangled).toEqual([])
    })
  }

  it('shows £0 rather than a negative price, so the field and the maths agree', () => {
    // The headline case from the issue.
    const state = hydrateStateFromUrl('?goalId=big&itemPrice=-500&takeHome=2500')
    expect(state.itemPrice).toBe(DEFAULT_STATE.itemPrice)
    expect(state.takeHome).toBe('2500')
  })

  it('trims surrounding whitespace off an otherwise valid figure', () => {
    // A number input cannot display " 1200 " — the browser blanks it — which
    // would re-create the very display/maths divergence this closes.
    expect(hydrateStateFromUrl('?goalId=big&itemPrice=%201200%20').itemPrice).toBe('1200')
  })

  it('caps an over-long itemName and leaves a normal one alone', () => {
    const long = 'x'.repeat(ITEM_NAME_MAX_LENGTH + 50)
    expect(hydrateStateFromUrl(`?goalId=big&itemName=${long}`).itemName).toHaveLength(ITEM_NAME_MAX_LENGTH)

    const exact = 'y'.repeat(ITEM_NAME_MAX_LENGTH)
    expect(hydrateStateFromUrl(`?goalId=big&itemName=${exact}`).itemName).toBe(exact)

    expect(hydrateStateFromUrl('?goalId=big&itemName=').itemName).toBe('')
    expect(hydrateStateFromUrl('?goalId=big&itemName=New+sofa').itemName).toBe('New sofa')
  })

  it('leaves a money field absent from the link at its default', () => {
    // Absent and invalid both land on the default, but for different reasons —
    // this pins that an absent field never goes through the sanitiser.
    const state = hydrateStateFromUrl('?goalId=big&itemPrice=500')
    expect(state.housing).toBe(DEFAULT_STATE.housing)
    expect(state.itemName).toBe(DEFAULT_STATE.itemName)
  })

  it('round-trips a state whose money fields all sit at the cap', () => {
    // The other half of #354: the ceiling must not break the round trip for
    // a state the inputs themselves can now hold.
    const atCap = { ...DEFAULT_STATE, goalId: 'big' as const }
    for (const field of MONEY_FIELDS) atCap[field] = String(MONEY_MAX)
    // carouselIndex is re-derived from goalId by design rather than shared
    // ('big' is 5th in carousel order), so it is the one expected change.
    expect(hydrateStateFromUrl(`?${buildShareParams(atCap).toString()}`)).toEqual({ ...atCap, carouselIndex: 4 })
  })

  it('still round-trips a state whose money fields are legitimately blank', () => {
    // DEFAULT_STATE leaves itemPrice/takeHome/grossSalary as '', which
    // buildShareParams writes as empty params. Those must come back as '' and
    // not be mistaken for tampering.
    const shared = { ...DEFAULT_STATE, goalId: 'emergency', takeHome: '2500' } satisfies typeof DEFAULT_STATE
    const restored = hydrateStateFromUrl(`?${buildShareParams(shared).toString()}`)
    // carouselIndex is re-derived from goalId by design rather than shared
    // ('emergency' is 3rd in carousel order), so it is the one expected change.
    expect(restored).toEqual({ ...shared, carouselIndex: 2 })
  })
})

describe('hydrateStateFromUrl — vehicle finance term', () => {
  // The term slider in VehiclePurchaseStep only ever offers TERM_RANGES[method],
  // and `chooseMethod` re-clamps on every method switch, so the app itself can't
  // produce an out-of-range pairing. A hand-edited (or stale) link can, and
  // `deriveVehicleResult` would quote that deal — hence the clamp on hydration.
  // Every expectation below reads the real TERM_RANGES rather than hard-coding
  // bounds, so changing a range updates the tests with it.

  it('clamps a term above the method maximum down to it', () => {
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=pcp&term=84').term).toBe(TERM_RANGES.pcp.max)
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=hp&term=84').term).toBe(TERM_RANGES.hp.max)
  })

  it('clamps a term below the method minimum up to it', () => {
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=hp&term=3').term).toBe(TERM_RANGES.hp.min)
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=pcp&term=1').term).toBe(TERM_RANGES.pcp.min)
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=loan&term=6').term).toBe(TERM_RANGES.loan.min)
  })

  it('leaves a term already inside its method range untouched', () => {
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=loan&term=72').term).toBe(72)
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=pcp&term=36').term).toBe(36)
  })

  it("keeps each method range's own endpoints", () => {
    for (const method of ['pcp', 'hp', 'loan'] as const) {
      const { min, max } = TERM_RANGES[method]
      expect(hydrateStateFromUrl(`?goalId=car&vehicleMethod=${method}&term=${min}`).term).toBe(min)
      expect(hydrateStateFromUrl(`?goalId=car&vehicleMethod=${method}&term=${max}`).term).toBe(max)
    }
  })

  it("leaves a cash link's term as read — cash has no term range", () => {
    // 84 is the generic `numberFields()` ceiling, which still applies.
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=cash&term=84').term).toBe(84)
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=cash&term=3').term).toBe(3)
  })

  it('still caps non-vehicle links at 60 whatever vehicleMethod says', () => {
    // A vehicleMethod param on a non-vehicle link must not unlock the wider range.
    expect(hydrateStateFromUrl('?goalId=big&vehicleMethod=loan&itemPrice=15000&term=84').term).toBe(60)
  })

  it('clamps against the hydrated method, not the default one', () => {
    // An invalid method falls back to the default (pcp), so the pcp range applies.
    expect(DEFAULT_STATE.vehicleMethod).toBe('pcp')
    expect(hydrateStateFromUrl('?goalId=car&vehicleMethod=lease&term=84').term).toBe(TERM_RANGES.pcp.max)
  })
})

describe('hydrateStateFromUrl — pay profile', () => {
  const LINK = '?goalId=big&mode=save&itemPrice=900'

  it('round-trips a student loan, a Postgraduate Loan and a pension', () => {
    const state = {
      ...DEFAULT_STATE,
      goalId: 'big' as const,
      itemPrice: '900',
      studentPlan: 'plan4' as const,
      postgradLoan: true,
      pensionArrangement: 'netpay' as const,
      pensionMode: 'amount' as const,
      pensionPercent: 7.5,
      pensionMonthlyAmount: '150',
    }
    const hydrated = hydrateStateFromUrl(`?${buildShareParams(state).toString()}`)
    expect(hydrated.studentPlan).toBe('plan4')
    expect(hydrated.postgradLoan).toBe(true)
    expect(hydrated.pensionArrangement).toBe('netpay')
    expect(hydrated.pensionMode).toBe('amount')
    expect(hydrated.pensionPercent).toBe(7.5)
    expect(hydrated.pensionMonthlyAmount).toBe('150')
  })

  it('leaves an older link without any of these on no loan and no pension', () => {
    const hydrated = hydrateStateFromUrl(LINK)
    expect(hydrated.studentPlan).toBe('none')
    expect(hydrated.postgradLoan).toBe(false)
    expect(hydrated.pensionArrangement).toBe('none')
  })

  it('ignores an unknown plan, arrangement or mode rather than trusting the query string', () => {
    const hydrated = hydrateStateFromUrl(`${LINK}&studentPlan=plan3&pensionArrangement=employer&pensionMode=lots`)
    expect(hydrated.studentPlan).toBe('none')
    expect(hydrated.pensionArrangement).toBe('none')
    expect(hydrated.pensionMode).toBe('percent')
  })

  it('does not switch on relief at source, which the Budget step does not offer yet', () => {
    expect(hydrateStateFromUrl(`${LINK}&pensionArrangement=ras`).pensionArrangement).toBe('none')
  })

  it("reads the Postgraduate Loan from '1' or '0' only", () => {
    expect(hydrateStateFromUrl(`${LINK}&postgradLoan=1`).postgradLoan).toBe(true)
    expect(hydrateStateFromUrl(`${LINK}&postgradLoan=0`).postgradLoan).toBe(false)
    expect(hydrateStateFromUrl(`${LINK}&postgradLoan=yes`).postgradLoan).toBe(false)
    expect(hydrateStateFromUrl(`${LINK}&postgradLoan=true`).postgradLoan).toBe(false)
  })
})

// #292: in salary mode `takeHome` is derived, never typed — BudgetStep
// recomputes it from the salary and the pay profile, and everything downstream
// reads only `takeHome`. A link was the one path that didn't: it copied
// `takeHome` as a plain money string, so a salary-mode link whose figure
// didn't match its salary and profile loaded inconsistent. The Budget step's
// payslip recomputed and showed one take-home while the verdict and result
// were worked out on another.
//
// Expected figures come from the engine rather than literals, so the April
// refresh of the loan thresholds updates both sides together.
/** A salary-mode link, with the pay-profile params the caller cares about. */
const salaryLink = (params: Record<string, string> = {}) =>
  '?' +
  new URLSearchParams({
    goalId: 'big',
    mode: 'save',
    saveFlavor: 'goal',
    itemPrice: '1200',
    takeHomeMode: 'salary',
    grossSalary: '35000',
    ...params,
  }).toString()

describe('hydrateStateFromUrl: salary-mode take-home is derived, not trusted', () => {
  it('replaces a mismatched takeHome with the derived figure', () => {
    // The issue's own URL: the link claims £2,393.30 while a £35,000 Plan 2
    // salary with a 5% net-pay pension takes home £2,234.52.
    const state = hydrateStateFromUrl(
      '?goalId=big&mode=save&saveFlavor=goal&itemPrice=1200&takeHomeMode=salary&grossSalary=35000&takeHome=2393.30' +
        '&studentPlan=plan2&postgradLoan=0&pensionArrangement=netpay&pensionMode=percent&pensionPercent=5',
    )

    expect(state.takeHome).toBe('2234.52')
    expect(state.takeHome).toBe(String(Math.round(monthlyTakeHomeFromGross(35000, CURRENT_TAX_YEAR, payProfileOf(state)) * 100) / 100))
  })

  it('derives it with no takeHome param at all', () => {
    const state = hydrateStateFromUrl(salaryLink({ studentPlan: 'plan2' }))

    expect(state.takeHome).not.toBe('')
    expect(state.takeHome).toBe(takeHomeFor('35000', payProfileOf(state)))
  })

  it.each(['none', ...STUDENT_LOAN_PLANS])('derives it with studentPlan=%s', (studentPlan) => {
    const state = hydrateStateFromUrl(salaryLink({ studentPlan, takeHome: '9999' }))

    expect(state.studentPlan).toBe(studentPlan)
    expect(state.takeHome).toBe(takeHomeFor('35000', payProfileOf(state)))
  })

  it('derives it with the postgraduate loan on, taking more than with it off', () => {
    const withLoan = hydrateStateFromUrl(salaryLink({ postgradLoan: '1', takeHome: '9999' }))
    const without = hydrateStateFromUrl(salaryLink({ postgradLoan: '0', takeHome: '9999' }))

    expect(withLoan.postgradLoan).toBe(true)
    expect(withLoan.takeHome).toBe(takeHomeFor('35000', payProfileOf(withLoan)))
    expect(Number(withLoan.takeHome)).toBeLessThan(Number(without.takeHome))
  })

  it.each(
    OFFERED_PENSION_ARRANGEMENTS.flatMap((pensionArrangement) =>
      (['percent', 'amount'] as const).map((pensionMode) => [pensionArrangement, pensionMode] as const),
    ),
  )('derives it for a %s pension given as %s', (pensionArrangement, pensionMode) => {
    const state = hydrateStateFromUrl(
      salaryLink({ pensionArrangement, pensionMode, pensionPercent: '5', pensionMonthlyAmount: '150', takeHome: '9999' }),
    )

    expect(state.pensionArrangement).toBe(pensionArrangement)
    expect(state.pensionMode).toBe(pensionMode)
    expect(state.takeHome).toBe(takeHomeFor('35000', payProfileOf(state)))
    // A pension was actually applied, so this isn't passing on a no-op profile.
    expect(Number(state.takeHome)).toBeLessThan(Number(hydrateStateFromUrl(salaryLink()).takeHome))
  })

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['zero', '0'],
    ['negative', '-5000'],
    ['junk', 'abc'],
    ['1e999', '1e999'],
  ])('leaves takeHome as read when grossSalary is %s', (_case, grossSalary) => {
    // The same thing the UI does with no salary typed: nothing is derived, so
    // whatever the link carried (held to isMoneyValue) stands.
    const params: Record<string, string> = { takeHome: '2000' }
    if (grossSalary !== undefined) params.grossSalary = grossSalary
    const search =
      '?' +
      new URLSearchParams({
        goalId: 'big',
        mode: 'save',
        saveFlavor: 'goal',
        itemPrice: '1200',
        takeHomeMode: 'salary',
        ...params,
      }).toString()

    const state = hydrateStateFromUrl(search)
    expect(state.takeHome).toBe('2000')
  })

  it('does not touch takeHome in take-home mode, even with a salary and profile present', () => {
    // There the typed figure is the authority; the salary is just remembered.
    const state = hydrateStateFromUrl(
      '?goalId=big&mode=save&saveFlavor=goal&itemPrice=1200&takeHomeMode=takehome&grossSalary=35000&takeHome=1234.56' +
        '&studentPlan=plan2&pensionArrangement=netpay&pensionMode=percent&pensionPercent=5',
    )

    expect(state.takeHomeMode).toBe('takehome')
    expect(state.takeHome).toBe('1234.56')
    expect(state.grossSalary).toBe('35000')
  })

  it('derives with no pension for a relief-at-source link, which is not offered yet', () => {
    const ras = hydrateStateFromUrl(
      salaryLink({ pensionArrangement: 'ras', pensionMode: 'percent', pensionPercent: '5', takeHome: '9999' }),
    )
    const none = hydrateStateFromUrl(salaryLink())

    // The arrangement falls back, so the derived figure must match a no-pension one.
    expect(ras.pensionArrangement).toBe('none')
    expect(ras.takeHome).toBe(none.takeHome)
    expect(ras.takeHome).toBe(takeHomeFor('35000', payProfileOf(ras)))
  })

  it('floors the derived take-home at zero when the pension takes more than the pay', () => {
    const state = hydrateStateFromUrl(
      '?goalId=big&mode=save&saveFlavor=goal&itemPrice=1200&takeHomeMode=salary&grossSalary=12000' +
        '&pensionArrangement=netpay&pensionMode=amount&pensionMonthlyAmount=5000&takeHome=9999',
    )

    expect(state.takeHome).toBe('0')
    expect(Number(state.takeHome)).toBeGreaterThanOrEqual(0)
  })

  it('round-trips a state the UI produced without changing takeHome', () => {
    // buildShareParams -> hydrateStateFromUrl must be a fixed point: the UI
    // already derived takeHome the same way, so re-deriving changes nothing.
    const uiState = {
      ...DEFAULT_STATE,
      goalId: 'big' as const,
      itemPrice: '1200',
      takeHomeMode: 'salary' as const,
      grossSalary: '35000',
      studentPlan: 'plan2' as const,
      postgradLoan: true,
      pensionArrangement: 'sacrifice' as const,
      pensionMode: 'percent' as const,
      pensionPercent: 5,
    }
    const derived = { ...uiState, takeHome: takeHomeFor(uiState.grossSalary, payProfileOf(uiState)) }

    const round = hydrateStateFromUrl(`?${buildShareParams(derived).toString()}`)
    expect(round.takeHome).toBe(derived.takeHome)
    // And again, so it is stable rather than merely changed once.
    expect(hydrateStateFromUrl(`?${buildShareParams(round).toString()}`).takeHome).toBe(derived.takeHome)
  })
})

describe('startOverUrl', () => {
  it('is the bare origin + pathname, dropping a shared link query string', () => {
    const sharedLink = new URL('https://example.co.uk/?goalId=car&itemPrice=9000&takeHome=2000')
    expect(startOverUrl(sharedLink)).toBe('https://example.co.uk/')
  })

  it('keeps the path of a non-root entry point', () => {
    expect(startOverUrl(new URL('https://example.co.uk/methodology/salary/?x=1#top'))).toBe('https://example.co.uk/methodology/salary/')
  })
})

/*
 * #376. A goal's seeds used to be assumed on-grid, so a shared link could
 * change the very result it was meant to reproduce: the car seeded
 * `growth: 9.9`, `buildShareParams` wrote `growth=9.9`, and hydration snapped
 * it onto the APR slider's 0.5% grid as 10 — a £20,000 PCP went from £317 to
 * £318 a month. This walks every goal rather than the car alone, so a future
 * off-grid seed is caught wherever it is added.
 */
/** The state the picker leaves behind for a goal, with enough money fields to produce a result (#376). */
const seededFor = (goal: (typeof GOALS)[number]) => ({
  ...DEFAULT_STATE,
  ...seedFromGoal(goal),
  itemName: 'Example',
  itemPrice: '20000',
  deposit: '2000',
  takeHome: '2500',
  housing: '400',
})

describe("a shared link reproduces the goal's own seeded plan (#376)", () => {
  it.each(GOALS.map((goal) => [goal.id, goal] as const))('keeps %s on the same growth and term', (_id, goal) => {
    const before = seededFor(goal)
    const after = hydrateStateFromUrl(`?${buildShareParams(before).toString()}`)

    expect(after.growth).toBe(before.growth)
    expect(after.term).toBe(before.term)
    expect(after.goalMonths).toBe(before.goalMonths)
    expect(after.coverMonths).toBe(before.coverMonths)
  })

  const vehicleGoals = GOALS.filter((goal) => goal.kind === 'vehicle')
  const savingGoals = GOALS.filter((goal) => goal.kind !== 'vehicle')

  it('splits the goals into the two result engines, with neither list empty', () => {
    expect(vehicleGoals.length).toBeGreaterThan(0)
    expect(savingGoals.length).toBeGreaterThan(0)
    expect(vehicleGoals.length + savingGoals.length).toBe(GOALS.length)
  })

  it.each(vehicleGoals.map((goal) => [goal.id, goal] as const))('gives %s an identical vehicle result', (_id, goal) => {
    const before = seededFor(goal)
    const after = hydrateStateFromUrl(`?${buildShareParams(before).toString()}`)
    const was = deriveVehicleResult(before)
    const now = deriveVehicleResult(after)

    expect(now?.financeMonthly).toBe(was?.financeMonthly)
    expect(now?.interestPaid).toBe(was?.interestPaid)
    expect(now?.headline).toBe(was?.headline)
    expect(now?.subheadline).toBe(was?.subheadline)
  })

  it.each(savingGoals.map((goal) => [goal.id, goal] as const))('gives %s an identical result', (_id, goal) => {
    const before = seededFor(goal)
    const after = hydrateStateFromUrl(`?${buildShareParams(before).toString()}`)

    expect(deriveResult(after)?.headline).toBe(deriveResult(before)?.headline)
    expect(deriveResult(after)?.contribution).toBe(deriveResult(before)?.contribution)
  })
})

/*
 * #384. A link used to carry the goal date as `goalMonths`, a count from the
 * day it was made, and hydration counted it from the day it was opened, so
 * the goal slid later by every month in between. A link now carries the goal
 * month itself as `goalDate`, and legacy `goalMonths` links still work.
 */
/** Makes a link for `goalMonths` from `madeOn`, then opens it on `openedOn`, as the recipient would. */
function shareThenOpen(goalMonths: number, madeOn: string, openedOn: string) {
  vi.setSystemTime(new Date(madeOn))
  const link = `?${buildShareParams({ ...DEFAULT_STATE, ...seedFromGoal(GOALS[1]), itemPrice: '3000', takeHome: '2500', goalMonths }).toString()}`
  vi.setSystemTime(new Date(openedOn))
  return { link, state: hydrateStateFromUrl(link) }
}

describe('hydrateStateFromUrl — a shared goal date stays put (#384)', () => {
  const HOLIDAY = '?goalId=holiday&mode=save&saveFlavor=goal&itemPrice=3000&takeHome=2500'

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('writes the goal month itself, and no relative count', () => {
    vi.setSystemTime(new Date('2026-12-03T12:00:00'))
    const params = buildShareParams({ ...DEFAULT_STATE, goalId: 'holiday', saveFlavor: 'goal', goalMonths: 8 })
    expect(params.get('goalDate')).toBe('2027-08')
    expect(params.has('goalMonths')).toBe(false)
  })

  it('shows the same month when opened months later, and asks for more each month', () => {
    // The issue's own example: made on 3 December 2026 for August 2027.
    const { link, state } = shareThenOpen(8, '2026-12-03T12:00:00', '2027-03-15T12:00:00')
    expect(link).toContain('goalDate=2027-08')
    expect(state.goalMonths).toBe(5)
    expect(addMonths(state.goalMonths)).toBe('August 2027')
    // £3,000 over the five months left, not the eight there were.
    expect(deriveResult(state)?.contribution).toBe(600)
  })

  it('keeps the month across a year boundary', () => {
    const { state } = shareThenOpen(3, '2026-12-31T23:00:00', '2027-01-01T09:00:00')
    expect(addMonths(state.goalMonths)).toBe('March 2027')
    expect(state.goalMonths).toBe(2)
  })

  it('reads the goal month the same way on the day it was made', () => {
    const { state } = shareThenOpen(8, '2026-12-03T12:00:00', '2026-12-28T12:00:00')
    expect(state.goalMonths).toBe(8)
  })

  it('holds a month that has already passed to next month', () => {
    vi.setSystemTime(new Date('2027-03-15T12:00:00'))
    expect(hydrateStateFromUrl(`${HOLIDAY}&goalDate=2027-01`).goalMonths).toBe(1)
    expect(hydrateStateFromUrl(`${HOLIDAY}&goalDate=1999-12`).goalMonths).toBe(1)
    expect(hydrateStateFromUrl(`${HOLIDAY}&goalDate=0000-01`).goalMonths).toBe(1)
  })

  it('holds the current month to next month', () => {
    vi.setSystemTime(new Date('2027-03-15T12:00:00'))
    const { goalMonths } = hydrateStateFromUrl(`${HOLIDAY}&goalDate=2027-03`)
    expect(goalMonths).toBe(1)
    expect(addMonths(goalMonths)).toBe('April 2027')
  })

  it('accepts December 9999, the furthest the goal-date field goes', () => {
    vi.setSystemTime(new Date('2027-03-15T12:00:00'))
    const { goalMonths } = hydrateStateFromUrl(`${HOLIDAY}&goalDate=9999-12`)
    expect(goalMonths).toBe(goalMonthsCeiling())
    expect(monthYearFromMonths(goalMonths)).toBe('12-9999')
  })

  it.each([
    ['a year past 9999', '10000-01'],
    ['month 13', '2027-13'],
    ['month 00', '2027-00'],
    ['MM-YYYY (the display form), month 13', '13-2027'],
    ['MM-YYYY, month 00', '00-2027'],
    ['MM-YYYY, a real month', '08-2027'],
    ['a one-digit month', '2027-8'],
    ['a two-digit year', '27-08'],
    ['a blank value', ''],
    ['junk text', 'next-summer'],
    ['a full date', '2027-08-01'],
    ['a signed year', '+2027-08'],
  ])('ignores %s and falls back to the default', (_label, raw) => {
    vi.setSystemTime(new Date('2027-03-15T12:00:00'))
    expect(hydrateStateFromUrl(`${HOLIDAY}&goalDate=${encodeURIComponent(raw)}`).goalMonths).toBe(DEFAULT_STATE.goalMonths)
  })

  it('trims surrounding whitespace, as the other numeric params do', () => {
    vi.setSystemTime(new Date('2027-03-15T12:00:00'))
    expect(hydrateStateFromUrl(`${HOLIDAY}&goalDate=%202027-08%20`).goalMonths).toBe(5)
  })

  it('prefers goalDate when a link carries both', () => {
    vi.setSystemTime(new Date('2027-03-15T12:00:00'))
    expect(hydrateStateFromUrl(`${HOLIDAY}&goalMonths=20&goalDate=2027-08`).goalMonths).toBe(5)
    expect(hydrateStateFromUrl(`${HOLIDAY}&goalDate=2027-08&goalMonths=20`).goalMonths).toBe(5)
  })

  it('falls back to a legacy goalMonths when the goalDate beside it is unusable', () => {
    vi.setSystemTime(new Date('2027-03-15T12:00:00'))
    expect(hydrateStateFromUrl(`${HOLIDAY}&goalMonths=20&goalDate=2027-13`).goalMonths).toBe(20)
  })

  it('still reads a legacy goalMonths link exactly as before, counting from the day it is opened', () => {
    vi.setSystemTime(new Date('2027-03-15T12:00:00'))
    const { goalMonths } = hydrateStateFromUrl(`${HOLIDAY}&goalMonths=8`)
    expect(goalMonths).toBe(8)
    expect(addMonths(goalMonths)).toBe('November 2027')
  })

  it('round-trips state → link → state with the goal date unchanged', () => {
    vi.setSystemTime(new Date('2026-12-03T12:00:00'))
    for (const months of [1, 2, 8, 11, 12, 13, 24, 600, goalMonthsCeiling()]) {
      const params = buildShareParams({ ...DEFAULT_STATE, goalId: 'holiday', saveFlavor: 'goal', goalMonths: months })
      expect(hydrateStateFromUrl(`?${params.toString()}`).goalMonths).toBe(months)
    }
  })
})
