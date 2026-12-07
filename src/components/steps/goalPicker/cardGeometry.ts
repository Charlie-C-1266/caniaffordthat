import type { CSSProperties } from 'react'

// The cover-flow geometry shared by each card's styling (GoalCard) and the
// check of how many cards fit in the stage (useCardReach). Kept in one place
// so the two can't drift: the reach is worked out from exactly the scale the
// cards are drawn at.

// Card width and the horizontal gap between adjacent cards' centres. The
// design's cover-flow spec is 250px wide, stepped 268px apart, which needs
// ~1100px of room for the focused card and one neighbour each side — so both
// are read from custom properties that index.css steps down on narrow
// viewports rather than being baked in here (see --goal-card-width).
export const CARD_WIDTH_VAR = '--goal-card-width'
export const CARD_STEP_X_VAR = '--goal-card-step-x'

/** Cards more than this many positions from centre are faded out, non-interactive and hidden from assistive tech. */
export const MAX_VISIBLE_OFFSET = 2

/** How far a card is shrunk at `distance` places from the focused one, floored so a far card never vanishes. */
export function cardScale(distance: number): number {
  return Math.max(0.7, 1 - distance * 0.13)
}

/** Whether a card at this offset is past the visible band: faded right out, so it must not be reachable at all. */
export function isHiddenOffset(offset: number): boolean {
  return Math.abs(offset) > MAX_VISIBLE_OFFSET
}

/** Per-card cover-flow transform, opacity, and stacking from its distance to the focused card. */
export function cardGeometry(offset: number): CSSProperties {
  const ax = Math.abs(offset)
  const hidden = isHiddenOffset(offset)
  // Written as an explicit +/- term rather than a signed multiplier, so the
  // generated calc() never reads `+ -3 * ...`.
  const step = offset === 0 ? '' : ` ${offset < 0 ? '-' : '+'} ${ax} * var(${CARD_STEP_X_VAR})`
  return {
    transform: `translateX(calc(-50%${step})) scale(${cardScale(ax)})`,
    opacity: hidden ? 0 : 1 - ax * 0.32,
    zIndex: 20 - ax,
    pointerEvents: hidden ? 'none' : 'auto',
  }
}

/**
 * How many places either side of the focused card a card can sit and still
 * lie wholly inside a stage `stageWidth` px across, given the card width and
 * centre-to-centre step in px. Never more than MAX_VISIBLE_OFFSET, never less
 * than 0: the focused card always counts, being the carousel's main control.
 *
 * The cards sit on a rail at the stage's centre, so a card `k` places out
 * reaches `k * step + width * scale(k) / 2` from it, and fits while that is
 * no more than half the stage. Measurements that aren't numbers (nothing laid
 * out yet) give 0, the safe answer.
 *
 * This is what keeps keyboard focus off cards the stage clips (#386). At
 * phone widths the neighbours only peek in from the edges; at 1280px the
 * cards two places out are cut by the stage edge too.
 */
export function cardReach(stageWidth: number, cardWidth: number, stepX: number): number {
  let reach = 0
  for (let k = 1; k <= MAX_VISIBLE_OFFSET; k += 1) {
    const fits = k * stepX + (cardWidth * cardScale(k)) / 2 <= stageWidth / 2
    // NaN compares false, so an unmeasured stage stops here too.
    if (!fits) break
    reach = k
  }
  return reach
}
