import { expect, type Page } from '@playwright/test'

/**
 * Advances from the goal-picker landing through the tailored Details and budget,
 * landing on the plan/timeframe step — the shared setup every other test starts
 * from. Uses Enter-to-advance (deterministic, no timer waits) rather than the
 * debounce-based auto-advance, which is already covered by useDebouncedAdvance's
 * own unit tests.
 *
 * Defaults to the "Big purchase" goal, whose name placeholder is "e.g. Wedding, new kitchen, sofa"
 * and which supports both save and finance, so a single helper covers both modes.
 */
export async function goToPlan(
  page: Page,
  options: {
    mode?: 'save' | 'monthly'
    goal?: string
    itemName?: string
    itemPrice?: string
    takeHome?: string
  } = {},
) {
  const { mode = 'save', goal = 'Big purchase', itemName = 'New sofa', itemPrice = '1200', takeHome = '2000' } = options

  await page.goto('/')

  // Focus the goal in the carousel (via its dot) then start with it.
  await page.getByRole('button', { name: `Go to ${goal}` }).click()
  await page.getByRole('button', { name: `Get started with ${goal}`, exact: true }).click()

  if (mode === 'monthly') await page.getByRole('button', { name: 'Pay monthly' }).click()

  await page.getByPlaceholder('e.g. Wedding, new kitchen, sofa').fill(itemName)
  const priceInput = page.locator('input[type="number"]').nth(0)
  await priceInput.fill(itemPrice)
  await priceInput.press('Enter')

  const takeHomeInput = page.locator('input[type="number"]').nth(1)
  await takeHomeInput.fill(takeHome)
  await takeHomeInput.press('Enter')

  // Common to both mode branches (save's "How do you want to plan it?" vs
  // finance's "Term and rate?"), so this wait works regardless of `mode`.
  await page.getByText(/Scroll for your result/).waitFor()
}

/** From the plan step, jumps straight to the result via the progress rail. */
export async function goToResult(page: Page) {
  await page.getByRole('button', { name: 'Result', exact: true }).click()
  await page.getByText('Copy result link').waitFor()
}

/**
 * Waits until the page has stopped scrolling. Landing on a step (from a share
 * link or "Get started") scrolls it into place, and a pointer test that starts
 * mid-scroll has the element slide out from under the mouse, which the page
 * sees as the pointer leaving. Resolves once `scrollY` has held still for ten
 * animation frames in a row.
 *
 * It cannot see a scroll that has not started yet. "Get started" scrolls on a
 * 260ms timer, longer than ten frames, so straight after that click this
 * resolves with the page still at the top and the jump yet to come (#438).
 * Wait for a sign that the scroll has happened first, such as
 * {@link waitForStep}.
 */
export async function waitForScrollToSettle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = window.scrollY
        let still = 0
        const tick = () => {
          still = window.scrollY === last ? still + 1 : 0
          last = window.scrollY
          if (still >= 10) resolve()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
  )
}

/**
 * Waits until the page has scrolled to `step` and stopped there.
 *
 * The progress rail marks a step current (`aria-current="step"`) only once
 * the step observer has seen its panel in the middle of the viewport, so it
 * proves the scroll has at least begun, which {@link waitForScrollToSettle}
 * alone cannot (#438). The same update reveals the step, sliding its tile up
 * into place; the suite runs with reduced motion, so that slide is
 * near-instant and over within the ten still frames. Waiting for the scroll
 * to settle after that leaves the tile where it will stay, so a pointer aimed
 * at it is not left behind by a late scroll, and a measurement reads the
 * tile at rest (#415).
 */
export async function waitForStep(page: Page, step: string) {
  await expect(page.getByLabel('Step progress').getByRole('button', { name: step, exact: true })).toHaveAttribute('aria-current', 'step')
  await waitForScrollToSettle(page)
}
