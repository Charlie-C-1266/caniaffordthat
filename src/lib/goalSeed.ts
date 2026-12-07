import { DEFAULT_STATE } from '../state/defaults'
import type { CalculatorState } from '../state/types'
import type { Goal, GoalSeeds, SeedableField } from './goals'

// Its own module rather than part of goals.ts because it needs
// `DEFAULT_STATE`, and state/defaults.ts already imports goals.ts (for
// `INITIAL_CAROUSEL_INDEX`). Importing the defaults back into goals.ts would
// make the two modules a cycle, which only works for as long as defaults.ts
// happens to be loaded first.

/**
 * The value every seedable planning field starts from before a goal says
 * otherwise. Typed `Required<GoalSeeds>`, so a field added to `SeedableField`
 * won't compile until it is given a default here too: a field missing from
 * this table would leak from one goal to the next, as `growth` did (#377).
 */
const PLANNING_DEFAULTS: Required<GoalSeeds> = {
  mode: DEFAULT_STATE.mode,
  saveFlavor: DEFAULT_STATE.saveFlavor,
  goalMonths: DEFAULT_STATE.goalMonths,
  term: DEFAULT_STATE.term,
  growth: DEFAULT_STATE.growth,
  coverMonths: DEFAULT_STATE.coverMonths,
}

/** The planning fields a goal can seed, as a list, for tests that walk them. */
export const SEEDABLE_FIELDS = Object.keys(PLANNING_DEFAULTS) as SeedableField[]

/**
 * The state patch applied when a goal is picked from the carousel: records the
 * goal, then sets every seedable planning field to the goal's own seed or,
 * where it has none, back to `DEFAULT_STATE`.
 *
 * The reset is the point (#377). Fields a goal didn't seed used to keep
 * whatever the previous goal left behind, so picking the car and then the
 * holiday carried the car's APR across as "Expected savings interest": the
 * same inputs gave a different answer depending on which goal was looked at
 * first. Resetting all of them, rather than having each goal seed every
 * field, means a goal added later can't bring the leak back.
 *
 * Only the planning fields are reset. The money the user typed (price,
 * take-home, outgoings, savings) and "About your pay" are carried over on
 * purpose, so switching goal doesn't make them type it all again.
 *
 * Shared-link hydration doesn't use this: `hydrateStateFromUrl` starts from
 * `DEFAULT_STATE` and reads each field from the link, so a link's own
 * `growth` and `term` are kept as written.
 */
export function seedFromGoal(goal: Goal): Partial<CalculatorState> {
  return { ...PLANNING_DEFAULTS, goalId: goal.id, ...goal.seeds }
}
