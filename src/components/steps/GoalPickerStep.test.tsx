// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, cleanup, fireEvent, act } from '@testing-library/react'
import { renderWithCalculator, calculator } from '../../test/renderWithCalculator'
import { GoalPickerStep } from './GoalPickerStep'
import { CAR_REPRESENTATIVE_APR, GOALS, INITIAL_CAROUSEL_INDEX, circularOffset, type Goal } from '../../lib/goals'
import { seedFromGoal } from '../../lib/goalSeed'
import { DEFAULT_STATE } from '../../state/defaults'
import type { CalculatorState } from '../../state/types'
import { installResizeObserver, resizeObserved } from '../../test/resizeObserver'

// The carousel's pure helpers (`wrapIndex`, `circularOffset`, `seedFromGoal`)
// are covered in lib/goals.test.ts and lib/goalSeed.test.ts; the component's own state wiring around
// them had no coverage at all. What's tested here is the timing- and
// internal-state-driven behaviour e2e can't reach at this granularity: the
// auto-rotate lifecycle (engage / hover / goal-picked / reduced-motion), the
// teleport-on-wrap flag, focus-vs-select on a card click, the delayed
// scroll after a goal is selected, which cards Tab can reach (#386) and the
// dots' target size and current-goal marking (#395).

const STEP_INDEX = 0
const noop = () => {}

// Mirrors the component's own constants (both are module-private there).
const AUTO_ROTATE_MS = 3200
const SELECT_SCROLL_DELAY_MS = 260
/** Cards this far from the focused one are faded out and non-interactive. */
const MAX_VISIBLE_OFFSET = 2

const LAST_INDEX = GOALS.length - 1
const CAR = GOALS[0]
const HOLIDAY = GOALS[1]
const MORTGAGE = GOALS[LAST_INDEX]

/** jsdom has no media-query engine, so the reduced-motion check is stubbed per test. */
function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: reduce && query.includes('reduce'), media: query })),
  )
}

function renderPicker(state: Partial<CalculatorState> = {}, scrollToIndex: (index: number) => void = noop) {
  renderWithCalculator(<GoalPickerStep index={STEP_INDEX} panelRef={noop} wrapperRef={noop} scrollToIndex={scrollToIndex} />)
  // Seeded after mount because the provider hydrates its own initial state
  // from the URL.
  if (Object.keys(state).length > 0) act(() => calculator().setFields(state))
}

const carouselIndex = () => calculator().state.carouselIndex

/**
 * A goal's card, whichever of its three accessible names it currently carries.
 * Matched on the aria-label itself rather than by role, so the card faded out
 * past the visible band — hidden from assistive tech, and so given no
 * accessible name by Testing Library's role query — can still be found.
 */
function cardFor(goal: Goal): HTMLElement {
  const name = goal.soon ? new RegExp(`^${goal.name} \\(coming soon\\)$`) : new RegExp(`^(Focus|Continue with) ${goal.name}$`)
  const card = [...document.querySelectorAll<HTMLElement>('button[aria-label]')].find((button) =>
    name.test(button.getAttribute('aria-label') ?? ''),
  )
  if (!card) throw new Error(`Could not find the card for ${goal.name}`)
  return card
}

const dotFor = (goal: Goal) => screen.getByRole('button', { name: `Go to ${goal.name}` })
const arrow = (label: 'Previous goal' | 'Next goal') => screen.getByRole('button', { name: label })

/** The landing CTA. A "Soon" goal's is named by its visible text, since it deliberately carries no aria-label. */
const ctaFor = (goal: Goal) => screen.getByRole('button', { name: goal.soon ? 'Coming soon' : `Get started with ${goal.name}` })

/** The inline `background` an arrow drives off its own hover state. */
/** The inline `transform` the CTA drives off its own hover state. */

/** The stage div carrying the hover handlers — two levels up from any card. */
function carouselStage(): HTMLElement {
  const stage = cardFor(CAR).parentElement?.parentElement
  if (!stage) throw new Error('Could not find the carousel stage')
  return stage
}

/** Advances the fake clock inside act, so React flushes whatever the timer wrote. */
function advanceBy(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

/** Cards that jump across the wrap seam drop `transform` from their transition. */
const teleportingGoals = () => GOALS.filter((goal) => !cardFor(goal).style.transition.includes('transform')).map((goal) => goal.id)

// With six cards, every single-step move sends exactly one card across the wrap
// seam — the one diametrically opposite the focus, which flips from the far end
// of the strip (offset +3, fully faded out) to the near edge of the other side,
// or back. That card is the only one allowed to jump, and because one end of
// its move is past the visible band it fades in or out in place rather than
// flying across the stage.
//
// Derived independently of the component (#156): a card that stays put
// relative to the strip shifts by exactly the jump, the other way to the
// focus, so anything else wrapped. Works for any jump size, not just one.
const seamCrossers = (from: number, to: number) => {
  const jump = circularOffset(to, from)
  return GOALS.filter((_, i) => circularOffset(i, to) - circularOffset(i, from) !== -jump).map((goal) => goal.id)
}

/** Whether card `i` is inside the faded-in band when card `centre` is focused. */
const visibleAt = (i: number, centre: number) => Math.abs(circularOffset(i, centre)) <= MAX_VISIBLE_OFFSET

/** Gives the stage a laid-out width and the wide card geometry, then lets the hook re-measure. */
function layOutStage(width: number) {
  const stage = carouselStage()
  Object.defineProperty(stage, 'clientWidth', { configurable: true, value: width })
  stage.style.setProperty('--goal-card-width', '250px')
  stage.style.setProperty('--goal-card-step-x', '268px')
  act(resizeObserved)
}

/** Each goal's tab index and aria-hidden, keyed by its offset from the focused card. */
const reachByOffset = () =>
  Object.fromEntries(
    GOALS.map((goal, i) => [circularOffset(i, carouselIndex()), [cardFor(goal).tabIndex, cardFor(goal).getAttribute('aria-hidden')]]),
  )

/** The goals whose dot is marked as the current one. */
const currentDots = () => GOALS.filter((goal) => dotFor(goal).getAttribute('aria-current') === 'true').map((goal) => goal.id)

/** A dot's visible pill: the one element inside its button. */
const pillOf = (goal: Goal) => {
  const pill = dotFor(goal).firstElementChild
  if (!(pill instanceof HTMLElement)) throw new Error(`expected a pill inside the ${goal.name} dot`)
  return pill
}

describe('GoalPickerStep', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    stubReducedMotion(false)
    installResizeObserver()
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  describe('auto-rotate', () => {
    it('advances the focused card on its own, once per interval', () => {
      renderPicker()
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX)

      advanceBy(AUTO_ROTATE_MS)
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX + 1)

      advanceBy(AUTO_ROTATE_MS)
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX + 2)
    })

    it('does not advance before the interval is up', () => {
      renderPicker()
      advanceBy(AUTO_ROTATE_MS - 1)
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX)
    })

    it('wraps back round to the first card past the last', () => {
      renderPicker({ carouselIndex: LAST_INDEX })
      advanceBy(AUTO_ROTATE_MS)
      expect(carouselIndex()).toBe(0)
    })

    it('stops for good once the user clicks a dot', () => {
      renderPicker()
      fireEvent.click(dotFor(HOLIDAY))
      expect(carouselIndex()).toBe(1)

      advanceBy(AUTO_ROTATE_MS * 3)
      expect(carouselIndex()).toBe(1)
    })

    it('stops for good once the user clicks an arrow', () => {
      renderPicker()
      fireEvent.click(arrow('Next goal'))
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX + 1)

      advanceBy(AUTO_ROTATE_MS * 3)
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX + 1)
    })

    it('stops for good once a goal is selected', () => {
      renderPicker()
      fireEvent.click(cardFor(CAR))
      expect(calculator().state.goalId).toBe(CAR.id)

      advanceBy(AUTO_ROTATE_MS * 3)
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX)
    })

    it('never starts when a goal is already chosen — e.g. someone arriving on a shared link', () => {
      renderPicker({ goalId: HOLIDAY.id })
      advanceBy(AUTO_ROTATE_MS * 2)
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX)
    })

    it('pauses while the carousel is hovered and resumes on mouse-leave', () => {
      renderPicker()
      // React derives onMouseEnter/onMouseLeave from mouseover/mouseout.
      fireEvent.mouseOver(carouselStage())
      advanceBy(AUTO_ROTATE_MS * 2)
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX)

      fireEvent.mouseOut(carouselStage())
      advanceBy(AUTO_ROTATE_MS)
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX + 1)
    })

    it('never starts when the visitor prefers reduced motion', () => {
      stubReducedMotion(true)
      renderPicker()
      advanceBy(AUTO_ROTATE_MS * 3)
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX)
    })
  })

  describe('clicking a card', () => {
    it('only focuses a card that is not already focused', () => {
      renderPicker()
      expect(cardFor(HOLIDAY).getAttribute('aria-label')).toBe(`Focus ${HOLIDAY.name}`)

      fireEvent.click(cardFor(HOLIDAY))
      expect(carouselIndex()).toBe(1)
      expect(calculator().state.goalId).toBeNull()
      // It's now the focused card, so a second click would select it.
      expect(cardFor(HOLIDAY).getAttribute('aria-label')).toBe(`Continue with ${HOLIDAY.name}`)
    })

    it('selects the card that is already focused — a second click gets you moving', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)
      fireEvent.click(cardFor(HOLIDAY))
      expect(calculator().state.goalId).toBeNull()

      fireEvent.click(cardFor(HOLIDAY))
      expect(calculator().state.goalId).toBe(HOLIDAY.id)
      advanceBy(SELECT_SCROLL_DELAY_MS)
      expect(scrollToIndex).toHaveBeenCalledWith(STEP_INDEX + 1)
    })
  })

  describe('selecting a goal', () => {
    it("applies the goal's seeds to state", () => {
      renderPicker()
      fireEvent.click(cardFor(CAR))
      const seeds = seedFromGoal(CAR)
      for (const [key, value] of Object.entries(seeds)) {
        expect(calculator().state[key as keyof CalculatorState]).toEqual(value)
      }
      // The car's seeds are the ones worth naming outright.
      expect(calculator().state.mode).toBe('monthly')
      expect(calculator().state.term).toBe(48)
      expect(calculator().state.growth).toBe(CAR_REPRESENTATIVE_APR)
    })

    it("resets the car's APR and term when another goal is picked after it (#377)", () => {
      renderPicker()
      fireEvent.click(cardFor(CAR))
      expect(calculator().state.growth).toBe(CAR_REPRESENTATIVE_APR)

      fireEvent.click(dotFor(HOLIDAY))
      fireEvent.click(cardFor(HOLIDAY))
      expect(calculator().state.goalId).toBe(HOLIDAY.id)
      // The holiday seeds neither, so both go back to the defaults rather
      // than keeping the car's 10% as "Expected savings interest".
      expect(calculator().state.growth).toBe(DEFAULT_STATE.growth)
      expect(calculator().state.term).toBe(DEFAULT_STATE.term)
    })

    it('holds the scroll back for a beat rather than jumping straight on', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)
      fireEvent.click(cardFor(CAR))
      expect(scrollToIndex).not.toHaveBeenCalled()

      advanceBy(SELECT_SCROLL_DELAY_MS - 1)
      expect(scrollToIndex).not.toHaveBeenCalled()

      advanceBy(1)
      expect(scrollToIndex).toHaveBeenCalledExactlyOnceWith(STEP_INDEX + 1)
    })

    it('can be driven from the "Get started" button instead of the card', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)
      fireEvent.click(screen.getByRole('button', { name: `Get started with ${CAR.name}` }))
      expect(calculator().state.goalId).toBe(CAR.id)
      advanceBy(SELECT_SCROLL_DELAY_MS)
      expect(scrollToIndex).toHaveBeenCalledWith(STEP_INDEX + 1)
    })

    it('is a no-op for a "Soon" goal, from either the card or the CTA', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)

      // Focus the Mortgage card the way a user would — via its dot.
      fireEvent.click(dotFor(MORTGAGE))
      expect(carouselIndex()).toBe(LAST_INDEX)

      const card = cardFor(MORTGAGE)
      expect(card.hasAttribute('disabled')).toBe(true)
      fireEvent.click(card)

      const cta = screen.getByRole('button', { name: 'Coming soon' })
      expect(cta.hasAttribute('disabled')).toBe(true)
      fireEvent.click(cta)

      advanceBy(SELECT_SCROLL_DELAY_MS)
      expect(calculator().state.goalId).toBeNull()
      expect(scrollToIndex).not.toHaveBeenCalled()
    })
  })

  describe('the pending scroll after a selection', () => {
    it('schedules exactly one scroll when the focused card is clicked twice inside the delay', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)

      // Focus it, then select it twice in quick succession — a double-click
      // on the focused card, or an impatient second press.
      fireEvent.click(cardFor(HOLIDAY))
      fireEvent.click(cardFor(HOLIDAY))
      advanceBy(SELECT_SCROLL_DELAY_MS - 1)
      fireEvent.click(cardFor(HOLIDAY))

      // Only one timer is ever pending, so the clock holds a single scroll
      // rather than one per click.
      expect(vi.getTimerCount()).toBe(1)
      advanceBy(SELECT_SCROLL_DELAY_MS)
      expect(scrollToIndex).toHaveBeenCalledExactlyOnceWith(STEP_INDEX + 1)

      // And nothing fires later either — a second scroll landing after the
      // user has moved on is the bug this guards.
      advanceBy(SELECT_SCROLL_DELAY_MS * 4)
      expect(scrollToIndex).toHaveBeenCalledTimes(1)
    })

    it('schedules exactly one scroll when Enter is pressed twice on the focused card', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)
      fireEvent.click(cardFor(HOLIDAY))

      // A keyboard user holding Enter: the browser fires a click per
      // keypress, which is the path the issue names alongside a double-click.
      const card = cardFor(HOLIDAY)
      fireEvent.keyDown(card, { key: 'Enter' })
      fireEvent.click(card)
      fireEvent.keyDown(card, { key: 'Enter' })
      fireEvent.click(card)

      expect(vi.getTimerCount()).toBe(1)
      advanceBy(SELECT_SCROLL_DELAY_MS * 4)
      expect(scrollToIndex).toHaveBeenCalledExactlyOnceWith(STEP_INDEX + 1)
    })

    it('restarts the delay from the second selection, not the first', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)
      fireEvent.click(screen.getByRole('button', { name: `Get started with ${CAR.name}` }))

      // 1ms before the first click's deadline, pick a different goal.
      advanceBy(SELECT_SCROLL_DELAY_MS - 1)
      fireEvent.click(dotFor(HOLIDAY))
      fireEvent.click(cardFor(HOLIDAY))
      expect(calculator().state.goalId).toBe(HOLIDAY.id)

      // The first click's deadline passes without a scroll: its timer was
      // replaced, not left to fire a beat early.
      advanceBy(1)
      expect(scrollToIndex).not.toHaveBeenCalled()

      // A full delay after the *second* click, and then exactly one scroll.
      advanceBy(SELECT_SCROLL_DELAY_MS - 1)
      expect(scrollToIndex).toHaveBeenCalledExactlyOnceWith(STEP_INDEX + 1)
    })

    it('leaves no scroll pending when the step unmounts inside the delay', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)
      fireEvent.click(cardFor(CAR))
      expect(vi.getTimerCount()).toBe(1)

      cleanup()
      // Cleared on unmount, so the callback never runs against refs the hook
      // has already torn down.
      expect(vi.getTimerCount()).toBe(0)
      advanceBy(SELECT_SCROLL_DELAY_MS * 4)
      expect(scrollToIndex).not.toHaveBeenCalled()
    })

    it('a focused "Soon" goal has no select handler, so nothing can start it', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)

      // Focus it the way a user would, via its dot.
      fireEvent.click(dotFor(MORTGAGE))
      expect(carouselIndex()).toBe(LAST_INDEX)

      const card = cardFor(MORTGAGE)
      const cta = screen.getByRole('button', { name: 'Coming soon' })
      // Two independent reasons it can't be started, which together are what
      // replaced the unreachable `if (goal.soon) return` inside select():
      // both controls are disabled...
      expect(card.hasAttribute('disabled')).toBe(true)
      expect(cta.hasAttribute('disabled')).toBe(true)
      // ...and the card's click would focus rather than select even if they
      // weren't, so no amount of clicking seeds a "Soon" goal.
      fireEvent.click(card)
      fireEvent.click(cta)

      advanceBy(SELECT_SCROLL_DELAY_MS * 4)
      expect(calculator().state.goalId).toBeNull()
      expect(scrollToIndex).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('does not cancel a pending scroll when a "Soon" goal is interacted with', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)
      fireEvent.click(cardFor(CAR))
      expect(vi.getTimerCount()).toBe(1)

      // A "Soon" card that isn't focused is not disabled — clicking it
      // focuses it, which is a real path a user can take inside the delay.
      fireEvent.click(cardFor(MORTGAGE))
      expect(carouselIndex()).toBe(LAST_INDEX)

      // Now focused, both its card and the CTA are disabled, and the card
      // does not even have `onSelect` wired (#207) — so `select` cannot run
      // for it, which is what keeps the car's pending scroll intact.
      expect(cardFor(MORTGAGE).hasAttribute('disabled')).toBe(true)
      fireEvent.click(cardFor(MORTGAGE))
      fireEvent.click(screen.getByRole('button', { name: 'Coming soon' }))

      // The car's scroll still lands, and the goal is still the car.
      advanceBy(SELECT_SCROLL_DELAY_MS)
      expect(calculator().state.goalId).toBe(CAR.id)
      expect(scrollToIndex).toHaveBeenCalledExactlyOnceWith(STEP_INDEX + 1)
    })

    it('schedules no scroll at all when only a "Soon" goal is reached for', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)
      fireEvent.click(dotFor(MORTGAGE))
      fireEvent.click(cardFor(MORTGAGE))
      fireEvent.click(screen.getByRole('button', { name: 'Coming soon' }))

      expect(vi.getTimerCount()).toBe(0)
      advanceBy(SELECT_SCROLL_DELAY_MS * 4)
      expect(scrollToIndex).not.toHaveBeenCalled()
    })
  })

  describe('the teleport-on-wrap flag', () => {
    it('leaves every card animating before anything has moved', () => {
      renderPicker()
      expect(teleportingGoals()).toEqual([])
    })

    it('times the slide with the --duration-carousel token, so reduced motion can collapse it', () => {
      // tokens.css drops the token to 0.01ms under prefers-reduced-motion; a
      // hard-coded duration here would quietly bypass that.
      renderPicker()
      for (const goal of GOALS) expect(cardFor(goal).style.transition).toContain('transform var(--duration-carousel) ')
    })

    it('teleports only the card crossing the seam on a one-step move', () => {
      renderPicker()
      fireEvent.click(arrow('Next goal'))
      const crossing = seamCrossers(INITIAL_CAROUSEL_INDEX, INITIAL_CAROUSEL_INDEX + 1)
      expect(crossing).toHaveLength(1)
      expect(teleportingGoals()).toEqual(crossing)
    })

    it('teleports only the card crossing the seam when wrapping off the first card', () => {
      renderPicker()
      fireEvent.click(arrow('Previous goal'))
      expect(carouselIndex()).toBe(LAST_INDEX)
      const crossing = seamCrossers(INITIAL_CAROUSEL_INDEX, LAST_INDEX)
      expect(crossing).toHaveLength(1)
      expect(teleportingGoals()).toEqual(crossing)
    })

    it.each([
      { label: 'forwards', arrowLabel: 'Next goal' as const, to: INITIAL_CAROUSEL_INDEX + 1 },
      { label: 'backwards, over the wrap seam', arrowLabel: 'Previous goal' as const, to: LAST_INDEX },
    ])('never teleports a card the user watches move all the way through ($label)', ({ arrowLabel, to }) => {
      renderPicker()
      fireEvent.click(arrow(arrowLabel))
      // Cards on screen at both ends of the move are the ones whose travel is
      // actually watched; every one of them has to animate.
      const watched = GOALS.filter((_, i) => visibleAt(i, INITIAL_CAROUSEL_INDEX) && visibleAt(i, to)).map((goal) => goal.id)
      expect(watched.length).toBeGreaterThan(1)
      for (const id of teleportingGoals()) expect(watched).not.toContain(id)
    })

    it('teleports only the seam-crossers on a jump of more than one position (#156)', () => {
      renderPicker()
      // Two dots along — far enough that no card is making a single step.
      const target = INITIAL_CAROUSEL_INDEX + 2
      fireEvent.click(dotFor(GOALS[target]))
      expect(carouselIndex()).toBe(target)

      const crossing = seamCrossers(INITIAL_CAROUSEL_INDEX, target)
      // The bug this replaces: every card teleported, so nothing slid. The
      // count is asserted so a fix that simply never teleports would fail too.
      expect(crossing).toHaveLength(2)
      expect(crossing.length).toBeLessThan(GOALS.length)
      expect(teleportingGoals()).toEqual(crossing)
    })

    it('slides the card gaining focus and the one losing it on a multi-position jump (#156)', () => {
      // The user-visible half of #156, and what the issue measured: the card
      // arriving at centre stage has to travel there. Note this is a weaker
      // claim than "nothing visible at both ends teleports", which holds for
      // single steps only — on a two-step jump the card at the far faded edge
      // (offset -2) wraps to the opposite edge (+2) and is visible, dimly, at
      // both ends. Sliding it would drag it straight through the focused
      // card, so teleporting it is right.
      renderPicker()
      const target = INITIAL_CAROUSEL_INDEX + 2
      fireEvent.click(dotFor(GOALS[target]))

      expect(teleportingGoals()).not.toContain(GOALS[target].id)
      expect(teleportingGoals()).not.toContain(GOALS[INITIAL_CAROUSEL_INDEX].id)
    })

    it('teleports only the seam-crossers on a backwards multi-position jump too', () => {
      // Backwards over the seam is the other direction `jump` has to get
      // right: `circularOffset` returns a negative jump here.
      renderPicker()
      const target = LAST_INDEX - 1
      fireEvent.click(dotFor(GOALS[target]))
      expect(carouselIndex()).toBe(target)

      const crossing = seamCrossers(INITIAL_CAROUSEL_INDEX, target)
      expect(crossing.length).toBeLessThan(GOALS.length)
      expect(teleportingGoals()).toEqual(crossing)
    })
  })
  describe('which cards Tab can reach (#386)', () => {
    it('keeps only the focused card in the tab order until the stage has been measured', () => {
      renderPicker()

      expect(reachByOffset()).toEqual({
        '-2': [-1, null],
        '-1': [-1, null],
        '0': [0, null],
        '1': [-1, null],
        '2': [-1, null],
        '3': [-1, 'true'],
      })
    })

    it('lets Tab reach the cards that fit wholly inside the stage, and no further', () => {
      renderPicker()
      // A 1280px window's stage: the cards one place out fit, two out are clipped.
      layOutStage(1200)

      expect(reachByOffset()).toEqual({
        '-2': [-1, null],
        '-1': [0, null],
        '0': [0, null],
        '1': [0, null],
        '2': [-1, null],
        '3': [-1, 'true'],
      })
    })

    it('lets Tab reach every visible card on a stage wide enough for them all', () => {
      renderPicker()
      layOutStage(1360)

      expect(reachByOffset()).toEqual({
        '-2': [0, null],
        '-1': [0, null],
        '0': [0, null],
        '1': [0, null],
        '2': [0, null],
        '3': [-1, 'true'],
      })
    })

    it('moves the hidden card along with the carousel, so it is always the one faded out', () => {
      renderPicker()
      for (const target of [0, 3, LAST_INDEX]) {
        fireEvent.click(dotFor(GOALS[target]))
        const hidden = GOALS.filter((goal) => cardFor(goal).getAttribute('aria-hidden') === 'true')
        expect(hidden.map((goal) => circularOffset(GOALS.indexOf(goal), target))).toEqual([3])
      }
    })

    it('stops auto-rotating once a card takes keyboard focus, so it is never carried off to the hidden end', () => {
      renderPicker()
      act(() => cardFor(CAR).focus())
      expect(document.activeElement).toBe(cardFor(CAR))

      advanceBy(AUTO_ROTATE_MS * 3)
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX)
    })
  })

  describe('the dots (#395)', () => {
    it('marks exactly one dot as current: the focused goal', () => {
      renderPicker()
      expect(currentDots()).toEqual([GOALS[INITIAL_CAROUSEL_INDEX].id])
    })

    it('follows the arrows, wrapping round both ends', () => {
      renderPicker()
      fireEvent.click(arrow('Previous goal'))
      expect(currentDots()).toEqual([MORTGAGE.id])

      fireEvent.click(arrow('Next goal'))
      expect(currentDots()).toEqual([CAR.id])

      fireEvent.click(arrow('Next goal'))
      expect(currentDots()).toEqual([HOLIDAY.id])
    })

    it('follows a dot click', () => {
      renderPicker()
      fireEvent.click(dotFor(MORTGAGE))
      expect(currentDots()).toEqual([MORTGAGE.id])
    })

    it('follows the auto-rotate, including its wrap back to the first goal', () => {
      renderPicker({ carouselIndex: LAST_INDEX - 1 })
      advanceBy(AUTO_ROTATE_MS)
      expect(currentDots()).toEqual([MORTGAGE.id])

      advanceBy(AUTO_ROTATE_MS)
      expect(currentDots()).toEqual([CAR.id])
    })

    it('gives every dot a hit area of at least --target-size-min, transparent around its pill', () => {
      // e2e/goal-carousel-dot-target-size.spec.ts measures the real boxes.
      renderPicker()
      for (const goal of GOALS) {
        const { style } = dotFor(goal)
        expect([style.minWidth, style.minHeight]).toEqual(['var(--target-size-min)', 'var(--target-size-min)'])
        expect(style.backgroundColor).toBe('transparent')
        expect([style.display, style.alignItems, style.justifyContent]).toEqual(['flex', 'center', 'center'])
      }
    })

    it('keeps the pill as it was: 8px dots, a 22px active pill, hidden from assistive tech', () => {
      renderPicker()
      const active = pillOf(CAR)
      const inactive = pillOf(HOLIDAY)

      expect([active.style.width, active.style.height]).toEqual(['22px', '8px'])
      expect(active.style.background).toBe('var(--accent-save)')
      expect([inactive.style.width, inactive.style.height]).toEqual(['8px', '8px'])
      expect(inactive.style.background).toBe('var(--dot-inactive-bg)')
      for (const goal of GOALS) expect(pillOf(goal).getAttribute('aria-hidden')).toBe('true')
    })

    it('times the stretch with a token, so reduced motion can collapse it', () => {
      renderPicker()
      expect(pillOf(CAR).style.transition).toContain('width var(--duration-carousel-dot)')
    })
  })

  describe('the carousel arrows', () => {
    it('moves the carousel when clicked', () => {
      renderPicker()
      fireEvent.click(arrow('Next goal'))
      expect(carouselIndex()).toBe(INITIAL_CAROUSEL_INDEX + 1)
    })

    it('take their hover background from the `.carousel-arrow` class, not an inline style', () => {
      // See SourcesLink.test.tsx: the hover is CSS, proven in a real browser
      // by e2e/goal-picker-hover-touch.spec.ts, and an inline background
      // would override it.
      renderPicker()
      for (const label of ['Previous goal', 'Next goal'] as const) {
        expect(arrow(label).classList.contains('carousel-arrow')).toBe(true)
        expect(arrow(label).style.background).toBe('')
      }
    })

    it('wraps rather than clamping: previous from the first goal lands on the last', () => {
      renderPicker()
      fireEvent.click(dotFor(CAR))
      expect(carouselIndex()).toBe(0)

      fireEvent.click(arrow('Previous goal'))
      expect(carouselIndex()).toBe(LAST_INDEX)
    })

    it('wraps rather than clamping: next from the last goal lands on the first', () => {
      renderPicker()
      fireEvent.click(dotFor(MORTGAGE))
      expect(carouselIndex()).toBe(LAST_INDEX)

      fireEvent.click(arrow('Next goal'))
      expect(carouselIndex()).toBe(0)
    })
  })

  describe('the "Get started" CTA', () => {
    it('names the focused goal for screen readers, while its visible text stays put', () => {
      renderPicker()
      const cta = ctaFor(CAR)
      expect(cta.getAttribute('aria-label')).toBe(`Get started with ${CAR.name}`)
      expect(cta.textContent).toContain('Get started')
      expect(cta.hasAttribute('disabled')).toBe(false)
    })

    it('takes its hover lift from the `.goal-cta` class, not an inline style', () => {
      // The CSS lifts only an enabled CTA (`:not(:disabled)`), so the disabled
      // "Soon" one keeps the class and relies on its `disabled` attribute.
      renderPicker()
      expect(ctaFor(CAR).classList.contains('goal-cta')).toBe(true)
      expect(ctaFor(CAR).style.transform).toBe('')
      fireEvent.click(dotFor(MORTGAGE))
      expect(ctaFor(MORTGAGE).classList.contains('goal-cta')).toBe(true)
      expect((ctaFor(MORTGAGE) as HTMLButtonElement).disabled).toBe(true)
      expect(ctaFor(MORTGAGE).style.cursor).toBe('not-allowed')
    })

    it('selects the goal when clicked', () => {
      const scrollToIndex = vi.fn()
      renderPicker({}, scrollToIndex)
      fireEvent.click(ctaFor(CAR))

      expect(calculator().state.goalId).toBe(CAR.id)
      advanceBy(SELECT_SCROLL_DELAY_MS)
      expect(scrollToIndex).toHaveBeenCalledExactlyOnceWith(STEP_INDEX + 1)
    })

    it('carries no aria-label for a "Soon" goal, so its visible text is the whole name', () => {
      renderPicker()
      fireEvent.click(dotFor(MORTGAGE))

      const cta = ctaFor(MORTGAGE)
      expect(cta.hasAttribute('aria-label')).toBe(false)
      expect(cta.textContent).toBe('Coming soon')
      expect(cta.hasAttribute('disabled')).toBe(true)
    })

    it('is a focusable native button, so Enter and Space activate it', () => {
      renderPicker()
      const cta = ctaFor(CAR)
      // Keyboard activation is the browser's own for a <button>, which jsdom
      // doesn't synthesise — e2e/core-flow.spec.ts presses the keys for real.
      // What's worth pinning here is that it stays a plain focusable button
      // rather than becoming a div with a click handler.
      expect(cta.tagName).toBe('BUTTON')
      expect(cta.getAttribute('type')).toBe('button')
      cta.focus()
      expect(document.activeElement).toBe(cta)
    })

    it('is not focusable while disabled', () => {
      renderPicker()
      fireEvent.click(dotFor(MORTGAGE))
      const cta = ctaFor(MORTGAGE)
      cta.focus()
      expect(document.activeElement).not.toBe(cta)
    })
  })

  /*
   * #414. After opening a shared link, picking a goal left the link's query
   * string in the address bar, so a reload brought the shared goal back over
   * the one just picked. Every way of picking has to drop it.
   */
  describe('picking a goal on a page opened from a shared link (#414)', () => {
    const SHARED = '/?goalId=big&itemName=Sofa&itemPrice=1500&takeHome=2000'

    /** Opens the picker as a shared link would leave it: the params in the URL and the state hydrated from them. */
    function openShared() {
      window.history.replaceState({}, '', SHARED)
      renderPicker()
      expect(calculator().state.goalId).toBe('big')
      expect(window.location.search).not.toBe('')
    }

    afterEach(() => {
      window.history.replaceState({}, '', '/')
    })

    it('drops the params when a card is clicked', () => {
      openShared()
      fireEvent.click(dotFor(HOLIDAY))
      expect(window.location.search).not.toBe('') // focusing a card isn't picking it
      fireEvent.click(cardFor(HOLIDAY))
      expect(calculator().state.goalId).toBe(HOLIDAY.id)
      expect(window.location.search).toBe('')
    })

    it('drops the params when "Get started" is pressed', () => {
      openShared()
      fireEvent.click(dotFor(HOLIDAY))
      fireEvent.click(ctaFor(HOLIDAY))
      expect(calculator().state.goalId).toBe(HOLIDAY.id)
      expect(window.location.search).toBe('')
    })

    it('drops the params when Enter picks the focused card', () => {
      openShared()
      fireEvent.click(dotFor(HOLIDAY))
      // As above, jsdom doesn't turn Enter on a button into a click, so the
      // click the browser would fire is fired by hand; the e2e spec presses
      // the key for real.
      const card = cardFor(HOLIDAY)
      fireEvent.keyDown(card, { key: 'Enter' })
      fireEvent.click(card)
      expect(window.location.search).toBe('')
    })

    it('drops the params when the goal the link carried is picked again', () => {
      openShared()
      const big = GOALS.find((goal) => goal.id === 'big')!
      fireEvent.click(ctaFor(big))
      expect(calculator().state.goalId).toBe('big')
      expect(window.location.search).toBe('')
    })

    it('keeps the params while nothing is picked, so a reload still shows the shared result', () => {
      openShared()
      fireEvent.click(dotFor(HOLIDAY))
      fireEvent.click(arrow('Next goal'))
      advanceBy(AUTO_ROTATE_MS * 2)
      expect(window.location.search).toBe(SHARED.slice(1))
    })
  })
})
