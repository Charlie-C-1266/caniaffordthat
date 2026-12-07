import { describe, it, expect } from 'vitest'
import { DEFAULT_STATE } from '../state/defaults'
import type { CalculatorState } from '../state/types'
import { deriveResult } from './derive'
import { CAR_REPRESENTATIVE_APR, GOALS, goalById } from './goals'
import { SEEDABLE_FIELDS, seedFromGoal } from './goalSeed'
import { hydrateStateFromUrl } from './urlState'
import { deriveVehicleResult } from './vehicle'

/** The goals the carousel lets someone pick: a "Soon" goal is shown but can't be selected. */
const SELECTABLE = GOALS.filter((goal) => !goal.soon)

/**
 * Money and "About your pay" inputs that give every goal a result, each set
 * away from its default so a reset of any of them would show. The vehicle
 * fields are included because the car flow reads them.
 */
const TYPED: CalculatorState = {
  ...DEFAULT_STATE,
  itemName: 'Example',
  itemPrice: '3000',
  takeHome: '2500',
  housing: '1000',
  utilities: '120',
  groceries: '250',
  transport: '90',
  debts: '40',
  savings: '150',
  savingsMonthly: '50',
  rate: 30,
  rateMode: 'percent',
  monthlyAmount: '200',
  studentPlan: 'plan2',
  postgradLoan: true,
  pensionArrangement: 'ras',
  pensionMode: 'amount',
  pensionPercent: 6,
  pensionMonthlyAmount: '100',
  vehicleMethod: 'hp',
  vehicleMileage: '20000',
  annualMiles: '10000',
}

/** Picks each goal in turn from `start`, as the carousel's `select` does. */
function pick(start: CalculatorState, ...goals: (typeof GOALS)[number][]): CalculatorState {
  const state = { ...start }
  for (const goal of goals) Object.assign(state, seedFromGoal(goal))
  return state
}

/** Everything in state but the goal and the planning fields a goal seeds: the inputs a switch must leave alone. */
function unseeded(state: CalculatorState): Partial<CalculatorState> {
  const rest: Partial<CalculatorState> = { ...state }
  delete rest.goalId
  for (const field of SEEDABLE_FIELDS) delete rest[field]
  return rest
}

/** The result each flow's own engine gives, so a pair can be compared whatever its kind. */
function resultFor(state: CalculatorState) {
  return goalById(state.goalId)?.kind === 'vehicle' ? deriveVehicleResult(state) : deriveResult(state)
}

describe('seedFromGoal', () => {
  it('records the goal id and seeds the car finance defaults', () => {
    const patch = seedFromGoal(goalById('car')!)
    expect(patch.goalId).toBe('car')
    expect(patch.mode).toBe('monthly')
    expect(patch.term).toBe(48)
    expect(patch.growth).toBe(CAR_REPRESENTATIVE_APR)
  })

  it('resets the planning fields a goal does not seed to their defaults', () => {
    expect(seedFromGoal(goalById('luxury')!)).toStrictEqual({
      goalId: 'luxury',
      mode: 'save',
      saveFlavor: 'duration',
      goalMonths: DEFAULT_STATE.goalMonths,
      term: DEFAULT_STATE.term,
      growth: DEFAULT_STATE.growth,
      coverMonths: DEFAULT_STATE.coverMonths,
    })
  })

  it('seeds the emergency cover months to the recommended 3-month starting target', () => {
    expect(seedFromGoal(goalById('emergency')!).coverMonths).toBe(3)
  })

  it.each(GOALS.map((goal) => [goal.id, goal] as const))(
    "sets every planning field for %s to the goal's seed or else the default",
    (_id, goal) => {
      const patch = seedFromGoal(goal)
      expect(Object.keys(patch).toSorted()).toEqual(['goalId', ...SEEDABLE_FIELDS].toSorted())
      const expected = Object.fromEntries(SEEDABLE_FIELDS.map((field) => [field, goal.seeds[field] ?? DEFAULT_STATE[field]]))
      expect(patch).toStrictEqual({ goalId: goal.id, ...expected })
      // Named outright, as these are the two that leaked (#377).
      expect(patch.growth).toBe(goal.seeds.growth ?? DEFAULT_STATE.growth)
      expect(patch.term).toBe(goal.seeds.term ?? DEFAULT_STATE.term)
    },
  )
})

/*
 * #377. Fields a goal didn't seed used to keep whatever the previous goal left
 * in state, so the car's APR carried over as the holiday's or emergency
 * fund's "Expected savings interest". The answer has to depend on the inputs
 * alone, never on which goal was looked at first.
 */
describe('switching goal (#377)', () => {
  const pairs = SELECTABLE.flatMap((first) => SELECTABLE.map((second) => [first.id, second.id, first, second] as const))

  it.each(pairs)('gives %s then %s the same state and result as picking the second goal fresh', (_a, _b, first, second) => {
    const switched = pick(TYPED, first, second)
    const fresh = pick(TYPED, second)
    expect(switched).toStrictEqual(fresh)
    const result = resultFor(fresh)
    expect(result).not.toBeNull()
    expect(resultFor(switched)).toStrictEqual(result)
  })

  it("doesn't carry the car's APR into a holiday as savings interest", () => {
    const holiday = { ...TYPED, savings: '0', housing: '0', utilities: '0', groceries: '0', transport: '0', debts: '0' }
    const afterCar = pick(holiday, goalById('car')!, goalById('holiday')!)
    expect(afterCar.growth).toBe(0)
    // £3,000 over the holiday's 8 months at 0% is exactly £375 a month; the
    // car's 10% used to bring it down to about £364.
    expect(deriveResult(afterCar)?.contribution).toBe(375)
  })

  it("doesn't carry the car's APR into an emergency fund either", () => {
    const fund = {
      ...DEFAULT_STATE,
      takeHome: '2500',
      housing: '1000',
      rate: 5,
    }
    const afterCar = pick(fund, goalById('car')!, goalById('emergency')!)
    expect(afterCar.growth).toBe(0)
    expect(afterCar.term).toBe(DEFAULT_STATE.term)
    // 3 x £1,000 at 5% of £1,500 spare cash (£75 a month) is 40 months; the
    // car's APR as interest used to make it 35.
    expect(deriveResult(afterCar)?.months).toBe(40)
  })

  it.each(pairs)('leaves the money and "About your pay" fields exactly as typed, %s then %s', (_a, _b, first, second) => {
    expect(unseeded(pick(TYPED, first, second))).toStrictEqual(unseeded(TYPED))
  })
})

describe("a shared link's own planning values (#377)", () => {
  // Hydration starts from DEFAULT_STATE and reads each field from the link;
  // it doesn't go through seedFromGoal, so the reset above can't overwrite
  // what the link carries.
  it('hydrates a holiday link with growth=3 to 3%, not 0', () => {
    const state = hydrateStateFromUrl('?goalId=holiday&mode=save&saveFlavor=goal&itemPrice=3000&takeHome=2500&growth=3&goalMonths=8')
    expect(state.growth).toBe(3)
  })

  it("keeps a finance link's own term", () => {
    expect(hydrateStateFromUrl('?goalId=big&mode=monthly&itemPrice=3000&takeHome=2500&term=36').term).toBe(36)
  })
})
