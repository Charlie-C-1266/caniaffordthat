import { describe, it, expect } from 'vitest'
import {
  CAR_REPRESENTATIVE_APR,
  GOALS,
  INITIAL_CAROUSEL_INDEX,
  KIND_PRESENTATION,
  circularOffset,
  goalById,
  presentationFor,
  seedFromGoal,
  wrapIndex,
} from './goals'
import type { GoalId } from '../state/types'

describe('GOALS config', () => {
  it('lists the six goals with the coming-soon Mortgage last', () => {
    expect(GOALS).toHaveLength(6)
    expect(GOALS.at(-1)?.id).toBe('mortgage')
    expect(GOALS.at(-1)?.soon).toBe(true)
    // Only Mortgage still ships as "Soon" — Vehicle now has its own flow.
    expect(GOALS.filter((g) => g.soon).map((g) => g.id)).toEqual(['mortgage'])
  })

  it('marks the car as the vehicle flow with a deposit field and no generic mode toggle', () => {
    const car = goalById('car')
    expect(car?.kind).toBe('vehicle')
    expect(car?.soon).toBeFalsy()
    // Only the vehicle kind carries a deposit label, so the narrowing is the check.
    if (car?.kind !== 'vehicle') throw new Error('expected the car to be the vehicle goal')
    expect(car.depositLabel).toBe('Deposit / part-exchange')
    // "How are you paying?" lives in the vehicle purchase step, so the
    // generic save/finance toggle would double up.
    expect(car?.allowModeToggle).toBe(false)
  })

  it('has unique ids', () => {
    const ids = GOALS.map((g) => g.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('gives every standard (non-emergency, selectable) goal a price headline', () => {
    for (const goal of GOALS) {
      if (goal.soon || goal.kind === 'emergency') continue
      expect(goal.priceHeadline, `${goal.id} should have a price headline`).toBeTruthy()
    }
  })

  it('provides a name placeholder whenever the name field is shown', () => {
    const named = GOALS.filter((goal) => goal.showName)
    expect(named.length).toBeGreaterThan(0)
    for (const goal of named) {
      expect(goal.namePlaceholder, `${goal.id}`).toBeTruthy()
    }
  })

  it('marks the emergency fund save-only with no price and no mode toggle', () => {
    const emergency = goalById('emergency')
    expect(emergency?.kind).toBe('emergency')
    expect(emergency?.allowModeToggle).toBe(false)
    expect(emergency?.priceHeadline).toBeUndefined()
    expect(emergency?.seeds.mode).toBe('save')
  })
})

const ofKind = (kind: string) => GOALS.filter((goal) => goal.kind === kind).map((goal) => goal.id)

describe('goal kinds', () => {
  it('makes the car the only vehicle and the fund the only emergency goal; every other goal is standard', () => {
    expect(ofKind('vehicle')).toEqual(['car'])
    expect(ofKind('emergency')).toEqual(['emergency'])
    expect(ofKind('standard')).toEqual(['holiday', 'luxury', 'big', 'mortgage'])
  })
})

describe('presentationFor', () => {
  it("reads the goal's kind, and the standard presentation before a goal is chosen", () => {
    expect(presentationFor(null)).toBe(KIND_PRESENTATION.standard)
    expect(presentationFor(goalById('holiday'))).toBe(KIND_PRESENTATION.standard)
    expect(presentationFor(goalById('emergency'))).toBe(KIND_PRESENTATION.emergency)
    expect(presentationFor(goalById('car'))).toBe(KIND_PRESENTATION.vehicle)
  })

  it("collects the emergency fund's essentials in Details, so Budget asks for none", () => {
    expect(KIND_PRESENTATION.emergency.budget.asksOutgoings).toBe(false)
    expect(KIND_PRESENTATION.standard.budget.asksOutgoings).toBe(true)
    expect(KIND_PRESENTATION.vehicle.budget.asksOutgoings).toBe(true)
  })

  it("doesn't ask the car for savings in Budget (its deposit is the same figure) and relabels its transport", () => {
    expect(KIND_PRESENTATION.vehicle.budget.savingsLabel).toBeNull()
    expect(KIND_PRESENTATION.vehicle.budget.outgoingOverrides.transport?.label).toBe('Transport (other than this car)')
    expect(KIND_PRESENTATION.standard.budget.outgoingOverrides).toEqual({})
  })
})

describe('INITIAL_CAROUSEL_INDEX', () => {
  it('points at the first selectable goal (Vehicle, now its calculator is live)', () => {
    expect(INITIAL_CAROUSEL_INDEX).toBe(0)
    expect(GOALS[INITIAL_CAROUSEL_INDEX].id).toBe('car')
    expect(GOALS[INITIAL_CAROUSEL_INDEX].soon).toBeFalsy()
  })
})

describe('goalById', () => {
  it('finds a known goal and returns null otherwise', () => {
    expect(goalById('car')?.name).toBe('Vehicle')
    expect(goalById(null)).toBeNull()
  })

  // The `?? null` fallback: the compiler rejects an unknown id, but a stale
  // shared link or a renamed goal can still hand one over at runtime, and the
  // callers all branch on null rather than expecting a throw.
  it('returns null for an id that is not in GOALS', () => {
    expect(goalById('not-a-goal' as GoalId)).toBeNull()
    expect(goalById('' as GoalId)).toBeNull()
  })

  it('returns the same object identity as the entry in GOALS', () => {
    expect(goalById('holiday')).toBe(GOALS.find((goal) => goal.id === 'holiday'))
  })
})

describe('wrapIndex', () => {
  it('loops out-of-range indices around a 6-item carousel', () => {
    expect(wrapIndex(0, 6)).toBe(0)
    expect(wrapIndex(5, 6)).toBe(5)
    expect(wrapIndex(6, 6)).toBe(0) // right off the end -> first
    expect(wrapIndex(-1, 6)).toBe(5) // left off the start -> last
    expect(wrapIndex(-7, 6)).toBe(5)
  })

  it('defaults to the real GOALS length', () => {
    expect(wrapIndex(-1)).toBe(GOALS.length - 1)
    expect(wrapIndex(GOALS.length)).toBe(0)
  })
})

describe('circularOffset', () => {
  it('takes the shorter way around, so the opposite card sits at the far end', () => {
    // 6 goals focused on index 0 -> forward offsets, with the two behind it
    // reached the short way as negatives.
    expect(circularOffset(0, 0, 6)).toBe(0)
    expect(circularOffset(1, 0, 6)).toBe(1)
    expect(circularOffset(5, 0, 6)).toBe(-1) // last card is one step left, not five right
    expect(circularOffset(4, 0, 6)).toBe(-2)
  })

  it('keeps neighbours one step apart across the wrap boundary', () => {
    // Focused on the last goal, the first goal is its right-hand neighbour.
    expect(circularOffset(0, 5, 6)).toBe(1)
    expect(circularOffset(5, 5, 6)).toBe(0)
  })
})

describe('seedFromGoal', () => {
  it('records the goal id and seeds the car finance defaults', () => {
    const patch = seedFromGoal(goalById('car')!)
    expect(patch.goalId).toBe('car')
    expect(patch.mode).toBe('monthly')
    expect(patch.term).toBe(48)
    expect(patch.growth).toBe(CAR_REPRESENTATIVE_APR)
  })

  it('only seeds fields the goal specifies, leaving others to keep their current value', () => {
    const patch = seedFromGoal(goalById('luxury')!)
    expect(patch).toStrictEqual({ goalId: 'luxury', mode: 'save', saveFlavor: 'duration' })
    expect('term' in patch).toBe(false)
    expect('goalMonths' in patch).toBe(false)
  })

  it('seeds the emergency cover months to the recommended 3-month starting target', () => {
    expect(seedFromGoal(goalById('emergency')!).coverMonths).toBe(3)
  })
})

// #316: the Details step's padding comes from each goal's presentation, so
// the properties have to reach it there too. The pixel fallback is what keeps
// desktop exactly as it was — the property is defined only under the phone
// media query.
describe("every goal's Details tile padding", () => {
  /** Every goal, plus the no-goal presentation behind the pre-goal Details placeholder. */
  const PRESENTATIONS = [...GOALS.map((goal) => ({ id: String(goal.id), goal })), { id: 'no goal yet', goal: null }]

  it.each(PRESENTATIONS)('$id builds it from the properties that tighten on a phone', ({ goal }) => {
    const { tilePadding } = presentationFor(goal).details
    // Both halves property-based, and each still naming a desktop fallback,
    // so no step can quietly lose its padding.
    expect(tilePadding).toMatch(/^var\(--tile-padding-y, \d+px\) var\(--tile-padding-x, \d+px\)$/)
  })
})
