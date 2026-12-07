import { DEFAULT_STATE } from '../state/defaults'
import { GOALS } from './goals'
import { goalMonthsCeiling, monthYearFromMonths, monthsFromMonthYear, num } from './calculations'
import { isMoneyValue, sanitiseItemName } from './fields'
import { OFFERED_PENSION_ARRANGEMENTS, STUDENT_LOAN_PLANS, payProfileOf, takeHomeFor } from './payProfile'
import { TERM_RANGES } from './vehicle'
import {
  APR_RANGE,
  COVER_MONTHS_RANGE,
  FINANCE_TERM_RANGE,
  PENSION_PERCENT_RANGE,
  SAVE_RATE_RANGE,
  SAVINGS_INTEREST_RANGE,
  VEHICLE_AGE_RANGE,
} from './sliderRanges'
import type { SliderRange } from './sliderRanges'
import type {
  BalloonMode,
  CalculatorState,
  GoalId,
  Mode,
  PensionArrangement,
  RateMode,
  SaveFlavor,
  StudentLoanPlan,
  TakeHomeMode,
  VehicleFinanceMethod,
} from '../state/types'

// The single source of truth for the shared-link round-trip. `buildShareParams`
// (serialise, used by "Copy result link") and `hydrateStateFromUrl` (deserialise,
// used on load) both read these lists, so a new shared field is added in one
// place and can't drift between the two sides.

// Exported so the tests can hold every shared string field to the sanitising
// rule below, and a field added here is covered without touching them.
export const STRING_FIELDS = [
  'itemName',
  'itemPrice',
  'takeHome',
  'grossSalary',
  'housing',
  'utilities',
  'groceries',
  'transport',
  'debts',
  'savings',
  'savingsMonthly',
  'monthlyAmount',
  'pensionMonthlyAmount',
  // Vehicle flow (harmless no-ops for other goals; all parsed lazily via num()).
  'balloonAmount',
  'vehicleMileage',
  'annualMiles',
  'mpg',
  'fuelPencePerLitre',
  'maintenanceMonthly',
  'insuranceAnnual',
  'taxAnnual',
] as const satisfies readonly (keyof CalculatorState)[]

/**
 * The numeric planning fields that round-trip, each with the range it's held
 * to on hydration. A query string is user-editable input, so a value the
 * slider could never have produced — out of range (`coverMonths=999`,
 * `rate=-5`) or between its steps (`pensionPercent=5.1234567`) — is pulled
 * onto the matching UI control's own grid rather than trusted. The bounds and
 * steps come from sliderRanges.ts, the same ranges the sliders use.
 *
 * `goalMonths` has no slider — the goal-date field produces it — so its
 * bounds come from what that field can express: next month at the floor, and
 * December 9999 at the ceiling (`goalMonthsCeiling`). Its ceiling counts from
 * today, so it is resolved per hydration rather than frozen in this table;
 * see `numberFields` below. It is only *read* from here, for links made
 * before #384: a link is now written with the goal month itself, `goalDate`
 * (see `GOAL_DATE` below).
 *
 * `growth` and `term` each drive more than one slider, so they're held here to
 * the widest of their sliders and narrowed to the one the shared goal and mode
 * actually show, once those are known (see the end of `hydrateStateFromUrl`).
 */
interface NumberField {
  key: 'rate' | 'growth' | 'goalMonths' | 'term' | 'coverMonths' | 'vehicleAge' | 'pensionPercent'
  min: number
  max?: number
  step: number
}

/**
 * Built per call rather than held as a module constant, because
 * `goalMonthsCeiling()` counts months from the current one: a table frozen at
 * import would still carry January's ceiling in February, and a long-lived
 * tab would drift further each month. Everything else here is static, and
 * rebuilding seven small objects costs nothing next to parsing a URL.
 */
function numberFields(): readonly NumberField[] {
  return [
    { key: 'rate', ...SAVE_RATE_RANGE },
    { key: 'growth', ...APR_RANGE }, // the wider of the two interest sliders
    // Goal-date floor is next month; ceiling is December 9999, the last month
    // the MM-YYYY field can express. Whole months either way.
    { key: 'goalMonths', min: 1, max: goalMonthsCeiling(), step: 1 },
    {
      key: 'term',
      min: 1,
      max: Math.max(FINANCE_TERM_RANGE.max, ...Object.values(TERM_RANGES).map((range) => range.max)),
      step: 1, // every term slider, standard and per vehicle method, is in whole months
    },
    { key: 'coverMonths', ...COVER_MONTHS_RANGE },
    { key: 'vehicleAge', ...VEHICLE_AGE_RANGE },
    { key: 'pensionPercent', ...PENSION_PERCENT_RANGE },
  ]
}

/** Pulls a value into a slider's bounds. */
const clampTo = (value: number, { min, max }: Pick<SliderRange, 'min' | 'max'>) => Math.min(max, Math.max(min, value))

/**
 * How many decimal places a step is written to. Snapping multiplies the step,
 * and a decimal step such as 0.1 drifts in binary floating point (`0.1 * 3` is
 * 0.30000000000000004), so the result is rounded back to the step's own
 * precision. Today's steps, 0.5 and 1, are exact in binary and never drift;
 * this keeps a future decimal step from leaking an artefact into the caption.
 */
function stepDecimals(step: number): number {
  const text = String(step)
  const point = text.indexOf('.')
  return point === -1 ? 0 : text.length - point - 1
}

/**
 * Pulls a value onto a slider's own grid: into `[min, max]`, then to the
 * nearest multiple of `step` counted from `min`, then back into range in case
 * rounding carried it past an end. An exact midpoint rounds away from zero
 * (`Math.round`), so `pensionPercent=5.25` lands on 5.5 rather than 5.
 *
 * Without the snap a link could carry a value the slider itself refuses: the
 * browser pins the thumb to the nearest step, so the control showed 5% while
 * the label beside it and the result's maths used 5.1234567% (#319). It is the
 * same rule as the clamp, one level finer — a shared link must never carry a
 * value the inputs themselves could not produce (#126, #127).
 */
function snapTo(value: number, { min, max = Infinity, step }: { min: number; max?: number; step: number }): number {
  const clamped = Math.min(max, Math.max(min, value))
  const steps = Math.round((clamped - min) / step)
  const snapped = Number((min + steps * step).toFixed(stepDecimals(step)))
  return Math.min(max, Math.max(min, snapped))
}

/**
 * The shapes a numeric planning param is read from: an optional sign, digits
 * with an optional fraction, and an optional exponent. Everything else falls
 * back to the field's default, which is how the enum and money params already
 * behave (`isMoneyValue` in fields.ts sets the same precedent).
 *
 * The gate exists because `Number()` is looser than it looks, in ways a link
 * shouldn't be able to exploit (#337):
 *
 * - `Number('')` and `Number('   ')` are **0**, not `NaN`. 0 is finite, so a
 *   truncated or hand-edited link (`?coverMonths=&rate=`) used to clamp up to
 *   the slider's *minimum* — a 1-month cushion, a 1% saving rate, a 1-month
 *   term — instead of leaving the default alone.
 * - `Number('0x10')` is 16, a figure no slider's own value can be written as.
 *
 * A sign and an exponent are allowed because only the parsed number is kept:
 * the slider is given `24`, never the `'+24'` the link carried, so neither
 * form can make the control disagree with the maths. That is looser than
 * `DISPLAYABLE_NUMBER` in fields.ts, which refuses `'+500'` for the money
 * fields: those are stored as the string itself, and a number input handed
 * `'+500'` shows blank.
 *
 * An explicit `0` and a negative value are still read and clamped to `min`:
 * they name a figure, they're just out of range, and that's the clamp's job.
 * Surrounding whitespace is trimmed off first, so `?term=%2012%20` is the 12
 * it plainly means. `'1_000'` and `'Infinity'` are refused here; `'1e999'`
 * passes the pattern but is caught by the `Number.isFinite` check below.
 */
const NUMERIC_PARAM = /^[+-]?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/

/**
 * The shape of the `goalDate` param: the goal month as a four-digit year and
 * two-digit month, `2027-08`.
 *
 * A link used to carry the goal as `goalMonths`, a count of months from
 * *today*, and hydration counted them from the day it was opened. So the goal
 * slid later by every month that passed before the link was opened: an
 * August 2027 holiday shared in December 2026 read November 2027 when opened
 * in March (#384). A link now carries the month itself, and the number of
 * months is worked out from it when the link is opened, so it asks for more
 * each month when fewer months are left, as it should.
 *
 * Year first, rather than the goal-date field's MM-YYYY: it is ISO 8601's
 * calendar-month form, the format `<input type="month">` and most tools read,
 * and it can't be mistaken for a day and month the way `08-2027` could by
 * someone reading the link. The field's own MM-YYYY is a display format; the
 * link is data.
 *
 * Exactly four digits of year, so the field's December 9999 ceiling holds and
 * a year past it is refused rather than clamped. A malformed value is ignored,
 * as the other params are, leaving the legacy `goalMonths` (or the default).
 */
const GOAL_DATE = /^(\d{4})-(\d{2})$/

/** The goal month `months` from now, written for a link: `2027-08`. */
function goalDateFromMonths(months: number): string {
  return monthYearFromMonths(months).replace(/^(\d{2})-(\d+)$/, '$2-$1')
}

/**
 * Months from now to a link's `goalDate`, or `null` if it isn't a real month
 * in the `GOAL_DATE` shape. A month already past, or the current one, is held
 * to next month, the earliest the goal-date field accepts: the link's date
 * can't be kept, and the nearest goal the user could pick is the honest
 * stand-in, at the higher monthly figure it needs.
 */
function monthsFromGoalDate(raw: string | null): number | null {
  const match = GOAL_DATE.exec(raw?.trim() ?? '')
  if (!match) return null
  const months = monthsFromMonthYear(`${match[2]}-${match[1]}`)
  if (months === null) return null
  return clampTo(months, { min: 1, max: goalMonthsCeiling() })
}

// `carouselIndex` is intentionally *not* shared: on load it's derived from
// `goalId` so a link always focuses the shared goal, regardless of where the
// sharer happened to leave the carousel.

function isMode(value: string | null): value is Mode {
  return value === 'save' || value === 'monthly'
}

function isSaveFlavor(value: string | null): value is SaveFlavor {
  return value === 'duration' || value === 'goal'
}

function isRateMode(value: string | null): value is RateMode {
  return value === 'percent' || value === 'amount'
}

function isTakeHomeMode(value: string | null): value is TakeHomeMode {
  return value === 'takehome' || value === 'salary'
}

function isVehicleMethod(value: string | null): value is VehicleFinanceMethod {
  return value === 'cash' || value === 'pcp' || value === 'hp' || value === 'loan'
}

function isBalloonMode(value: string | null): value is BalloonMode {
  return value === 'known' || value === 'estimate'
}

function isStudentPlan(value: string | null): value is StudentLoanPlan | 'none' {
  return value === 'none' || STUDENT_LOAN_PLANS.some((plan) => plan === value)
}

/** Only the arrangements the Budget step offers: a link can't switch on one the site doesn't explain yet. */
function isOfferedPensionArrangement(value: string | null): value is PensionArrangement | 'none' {
  return value === 'none' || OFFERED_PENSION_ARRANGEMENTS.some((arrangement) => arrangement === value)
}

function isGoalId(value: string | null): value is GoalId {
  return value !== null && GOALS.some((g) => g.id === value)
}

/**
 * Serialises the shared subset of state into query params for "Copy result
 * link". `goalId` is only included when a goal has been chosen; everything else
 * (mode, save flavour, the money fields, the numeric planning values) always
 * round-trips. The goal date goes as the month itself, `goalDate`, never as
 * the legacy `goalMonths` count (#384).
 */
export function buildShareParams(state: CalculatorState): URLSearchParams {
  const params = new URLSearchParams()
  if (state.goalId !== null) params.set('goalId', state.goalId)
  params.set('mode', state.mode)
  params.set('saveFlavor', state.saveFlavor)
  params.set('rateMode', state.rateMode)
  params.set('takeHomeMode', state.takeHomeMode)
  params.set('vehicleMethod', state.vehicleMethod)
  params.set('balloonMode', state.balloonMode)
  params.set('studentPlan', state.studentPlan)
  params.set('postgradLoan', state.postgradLoan ? '1' : '0')
  params.set('pensionArrangement', state.pensionArrangement)
  params.set('pensionMode', state.pensionMode)
  for (const field of STRING_FIELDS) params.set(field, state[field])
  for (const { key } of numberFields()) {
    if (key !== 'goalMonths') params.set(key, String(state[key]))
  }
  params.set('goalDate', goalDateFromMonths(state.goalMonths))
  return params
}

/**
 * Reconstructs state from a shared "Copy result link" URL. Hydration kicks in
 * when either `goalId` or `itemPrice` is present — `goalId` covers the
 * price-less emergency fund (which would otherwise never hydrate, having no
 * price to key on), `itemPrice` keeps older price-only links working. Enum and goal fields are validated rather than
 * trusted, since a query string is user-controllable input.
 *
 * Salary-mode take-home is re-derived from the salary and pay profile rather
 * than trusted, so the figure can't disagree with the payslip the Budget step
 * shows (#292). In take-home mode the typed figure is kept as read.
 */
export function hydrateStateFromUrl(search: string): CalculatorState {
  const params = new URLSearchParams(search)
  if (!params.has('goalId') && !params.has('itemPrice')) return DEFAULT_STATE

  const state: CalculatorState = { ...DEFAULT_STATE }

  const goalId = params.get('goalId')
  const goal = isGoalId(goalId) ? GOALS.find((g) => g.id === goalId) : undefined
  // A "Soon" goal (e.g. an old link to a since-disabled calculator) must not
  // reopen its flow — ignore it so hydration falls back to the goal picker.
  if (goal && !goal.soon) {
    state.goalId = goal.id
    // Focus the carousel on the shared goal so "Pick another goal" starts there.
    state.carouselIndex = GOALS.indexOf(goal)
  }

  const mode = params.get('mode')
  if (isMode(mode)) state.mode = mode
  // A goal with no save/finance toggle has exactly one mode the UI can put it
  // in, so a link must not be able to carry the other one. The emergency fund
  // is the case that mattered: `mode=monthly` fell through every saving branch
  // in `deriveResult` into the finance one, which quoted a loan repayment, an
  // APR and interest under copy that called it saving (#342). It also skipped
  // the save-mode `growth` clamp below, letting a 30% "savings interest"
  // through. Same rule as the clamps: a link may not carry a value the inputs
  // themselves could not produce (#126, #127). The `soon` guard matches the
  // goalId one above — a disabled goal is ignored, so its mode is too.
  if (goal && !goal.soon && !goal.allowModeToggle) state.mode = goal.defaultMode

  const saveFlavor = params.get('saveFlavor')
  if (isSaveFlavor(saveFlavor)) state.saveFlavor = saveFlavor

  const rateMode = params.get('rateMode')
  if (isRateMode(rateMode)) state.rateMode = rateMode

  const takeHomeMode = params.get('takeHomeMode')
  if (isTakeHomeMode(takeHomeMode)) state.takeHomeMode = takeHomeMode

  const vehicleMethod = params.get('vehicleMethod')
  if (isVehicleMethod(vehicleMethod)) state.vehicleMethod = vehicleMethod

  const balloonMode = params.get('balloonMode')
  if (isBalloonMode(balloonMode)) state.balloonMode = balloonMode

  const studentPlan = params.get('studentPlan')
  if (isStudentPlan(studentPlan)) state.studentPlan = studentPlan

  // A boolean travels as '1' or '0'; anything else leaves the default.
  const postgradLoan = params.get('postgradLoan')
  if (postgradLoan === '1' || postgradLoan === '0') state.postgradLoan = postgradLoan === '1'

  const pensionArrangement = params.get('pensionArrangement')
  if (isOfferedPensionArrangement(pensionArrangement)) state.pensionArrangement = pensionArrangement

  const pensionMode = params.get('pensionMode')
  if (isRateMode(pensionMode)) state.pensionMode = pensionMode

  // The string fields were previously copied verbatim, which let a link carry
  // values the inputs themselves refuse: a negative price (`MoneyInput` clamps
  // those to "0", so the field showed -500 while `num()` used 0 — exactly the
  // divergence #30 closed), non-numeric junk, `1e999`, or an unbounded
  // `itemName` that stretches the result headline. Each is now held to the
  // same rule as the field that captures it, falling back to the default.
  for (const field of STRING_FIELDS) {
    const value = params.get(field)
    if (value === null) continue
    if (field === 'itemName') state[field] = sanitiseItemName(value)
    else state[field] = isMoneyValue(value) ? value.trim() : DEFAULT_STATE[field]
  }

  for (const field of numberFields()) {
    const raw = params.get(field.key)?.trim()
    // A missing, blank or unparseable param leaves DEFAULT_STATE[field.key]
    // alone. See NUMERIC_PARAM above for why `Number()` alone isn't enough.
    if (raw === undefined || !NUMERIC_PARAM.test(raw)) continue
    const value = Number(raw)
    if (Number.isFinite(value)) state[field.key] = snapTo(value, field)
  }

  // The goal month, if the link carries a usable one, wins over a legacy
  // `goalMonths` read above (#384). Only a hand-made link carries both, as
  // `buildShareParams` writes `goalDate` alone; a malformed `goalDate` leaves
  // whatever `goalMonths` gave, or the default.
  const goalMonthsFromDate = monthsFromGoalDate(params.get('goalDate'))
  if (goalMonthsFromDate !== null) state.goalMonths = goalMonthsFromDate

  // The three re-clamps below narrow an already-snapped value, and every range
  // they narrow to is a whole number of months or a multiple of 0.5% offset
  // from the same floor as the range above, so clamping cannot knock a value
  // back off its step. urlState.test.ts pins that rather than assuming it.
  //
  // The 84-month ceiling above exists only for the vehicle bank loan; every
  // other flow's term slider stops at FINANCE_TERM_RANGE's max, so a crafted
  // non-vehicle link can't smuggle in a term the UI couldn't have produced.
  if (goal?.kind !== 'vehicle') state.term = clampTo(state.term, FINANCE_TERM_RANGE)
  // The same reasoning, one level finer, inside the vehicle flow: the term
  // slider only ever offers the active method's own `TERM_RANGES`, so a link
  // must not be able to load a deal the UI could never have produced (an
  // 84-month PCP, a 3-month HP) and have `deriveVehicleResult` quote it.
  // `cash` has no term range, and `chooseMethod` clamps again on the way back
  // to a finance method, so a cash link's term is left as read.
  else if (state.vehicleMethod !== 'cash') {
    state.term = clampTo(state.term, TERM_RANGES[state.vehicleMethod])
  }

  // `growth` is the APR whenever the flow is financing, which the vehicle flow
  // always is, whatever `mode` a link carries. When saving it's the savings
  // interest, whose slider stops lower, so a crafted saving link is held to
  // that.
  if (goal?.kind !== 'vehicle' && state.mode === 'save') state.growth = clampTo(state.growth, SAVINGS_INTEREST_RANGE)

  // In salary mode `takeHome` is derived, never typed: BudgetStep recomputes it
  // from the salary and the pay profile whenever either changes, and everything
  // downstream (verdict, projection, budget split) reads only `takeHome`. A
  // link was the one path that didn't, copying `takeHome` as a plain money
  // string — so a salary-mode link whose figure didn't match its salary and
  // profile loaded inconsistent: the Budget step's payslip recomputed and
  // showed one take-home while the result was worked out on another (#292).
  //
  // This isn't only hand-edited links. `takeHome` depends on data that changes
  // every April — the Plan 1 and Plan 4 thresholds rise each year and Plan 5
  // follows RPI from April 2027 (see taxYears.ts and
  // docs/salary-engine-monotonicity.md) — so every salary-mode link with a
  // Plan 1/4/5 loan carries a figure that goes stale when the next table lands.
  //
  // Re-derived here with the same helper BudgetStep uses, so the two can't
  // disagree. It runs last, once the salary string and every pay-profile field
  // have been read and sanitised. Take-home mode is untouched: there the typed
  // figure is the authority.
  if (state.takeHomeMode === 'salary' && num(state.grossSalary) > 0) {
    state.takeHome = takeHomeFor(state.grossSalary, payProfileOf(state))
  }

  return state
}

/**
 * Where the error boundary's "Start over" reloads to: the bare origin +
 * pathname, deliberately dropping any query string. State hydrated from a
 * shared link's params is one plausible crash source, so recovering into the
 * same URL could just re-crash on arrival.
 */
export function startOverUrl({ origin, pathname }: Pick<Location, 'origin' | 'pathname'> = window.location): string {
  return `${origin}${pathname}`
}

/**
 * Drops a shared link's query string from the address bar, so a reload starts
 * clean rather than re-hydrating the shared state over whatever the user has
 * done since. "Start over" calls it, and so does picking a goal from the
 * carousel (#414): the user has left the shared result behind either way,
 * and before this a refresh after picking a new goal brought the old one back.
 *
 * Opening a link doesn't call it. The params stay until the user moves on,
 * so reloading a shared result still shows that result.
 *
 * `replaceState`, not `pushState`, so Back doesn't return to the shared URL
 * and re-hydrate it. A no-op when there is no query string, which keeps a
 * goal pick on a plain visit from writing to history for nothing.
 *
 * The hash is dropped along with the query, as `startOverUrl` drops it: the
 * calculator is one page and links to no fragment, so a hash on a shared link
 * isn't something the user chose to keep.
 */
export function clearShareParams(): void {
  if (window.location.search === '') return
  window.history.replaceState({}, '', startOverUrl())
}
