// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import { useCardReach } from './useCardReach'
import { installResizeObserver, observedElementCount, resizeObserved } from '../../../test/resizeObserver'

// jsdom lays nothing out, so each test sets the two things the hook reads by
// hand: the stage's width, and the card geometry's custom properties, which
// index.css would otherwise supply.

/** Renders a stage wired to the hook and shows the reach as its text. */
function Stage() {
  const [ref, reach] = useCardReach()
  return (
    <div ref={ref} data-testid="stage">
      {reach}
    </div>
  )
}

/** Sets the width the stage reports and the card geometry it inherits. */
function layOut(stage: HTMLElement, width: number, geometry: { card: string; step: string } | null) {
  Object.defineProperty(stage, 'clientWidth', { configurable: true, value: width })
  if (geometry === null) return
  stage.style.setProperty('--goal-card-width', geometry.card)
  stage.style.setProperty('--goal-card-step-x', geometry.step)
}

const WIDE = { card: '250px', step: '268px' }
const NARROW = { card: '200px', step: '132px' }

describe('useCardReach', () => {
  beforeEach(installResizeObserver)
  afterEach(cleanup)

  it('reports only the focused card before anything is laid out', () => {
    const { getByTestId } = render(<Stage />)

    expect(getByTestId('stage').textContent).toBe('0')
  })

  it('measures the stage once it is attached and again whenever it resizes', () => {
    const { getByTestId } = render(<Stage />)
    const stage = getByTestId('stage')

    layOut(stage, 1360, WIDE)
    act(resizeObserved)
    expect(stage.textContent).toBe('2')

    layOut(stage, 1200, WIDE)
    act(resizeObserved)
    expect(stage.textContent).toBe('1')

    // Below 600px index.css swaps in the narrow geometry, read afresh.
    layOut(stage, 520, NARROW)
    act(resizeObserved)
    expect(stage.textContent).toBe('1')

    layOut(stage, 348, NARROW)
    act(resizeObserved)
    expect(stage.textContent).toBe('0')
  })

  it('watches the stage while mounted and lets it go on unmount', () => {
    const { unmount } = render(<Stage />)
    expect(observedElementCount()).toBe(1)

    unmount()
    expect(observedElementCount()).toBe(0)
  })

  it('stays at the focused card alone when the geometry custom properties are missing', () => {
    const { getByTestId } = render(<Stage />)
    const stage = getByTestId('stage')

    layOut(stage, 1360, null)
    act(resizeObserved)
    expect(stage.textContent).toBe('0')
  })
})
