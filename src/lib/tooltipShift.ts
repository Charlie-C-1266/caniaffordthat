/**
 * Horizontal placement for InfoHint's tooltip (#345).
 *
 * The tooltip is centred above its "?" button. Near either edge of a phone
 * screen that centring pushes it past the viewport: on the left the text is
 * cut off (the page can't scroll left), and on the right the page gains
 * sideways scroll while the hint is open. This works out how far to slide it
 * from the centred position so it stays a gutter's width inside the viewport,
 * and leaves it centred whenever it already fits.
 */

/** The gap, in px, kept between the tooltip and either edge of the viewport. */
export const TOOLTIP_VIEWPORT_GUTTER = 16

/** Where the "?" button sits and how wide its tooltip is, all in viewport px. */
export interface TooltipShiftInput {
  /** The x coordinate of the button's centre, which the tooltip is centred on. */
  anchorCentre: number
  /** The tooltip's rendered width. */
  tooltipWidth: number
  /** The width of the viewport the tooltip has to stay inside. */
  viewportWidth: number
}

/**
 * The horizontal offset, in px, to add to the tooltip's centred position so
 * it sits at least {@link TOOLTIP_VIEWPORT_GUTTER} inside both edges of the
 * viewport. Negative moves it left, positive right, and 0 leaves it centred.
 *
 * If the tooltip is too wide to fit between the two gutters at all (its CSS
 * width cap is meant to rule this out), the left edge wins: the start of the
 * text stays on screen, and any overflow falls off the right, where the page
 * can at least be scrolled to reach it.
 */
export function tooltipShift({ anchorCentre, tooltipWidth, viewportWidth }: TooltipShiftInput): number {
  const centredLeft = anchorCentre - tooltipWidth / 2
  const maxLeft = viewportWidth - TOOLTIP_VIEWPORT_GUTTER - tooltipWidth
  const left = Math.max(TOOLTIP_VIEWPORT_GUTTER, Math.min(centredLeft, maxLeft))
  return left - centredLeft
}
