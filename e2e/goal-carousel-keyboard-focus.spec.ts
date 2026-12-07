import { test, expect, type Page } from '@playwright/test'

// Keyboard focus in the goal carousel (#386). The cards past the visible band
// are faded to opacity 0, and at narrow widths even the visible neighbours are
// mostly clipped by the stage, yet every card used to stay a focusable button:
// Tab could land on a card nobody could see, with its focus ring drawn
// off-screen or not at all (WCAG 2.4.7 and 2.4.11). Now only cards lying wholly
// inside the stage are in the tab order, and the faded ones are hidden from
// assistive tech as well.
//
// Whether a card is visible or clipped is a question of real layout and
// opacity, so it has to be measured in a browser. The rules behind it are
// unit tested in GoalCard.test.tsx and cardGeometry.test.ts.

const WIDTHS = [320, 390, 1280]
const HEIGHT = 900
// The first goal, one from the middle, and the last.
const GOALS = ['Vehicle', 'Luxury item', 'Mortgage']
const LAST_GOAL = 'Mortgage'
// Enough presses to cover every card, the arrows, the CTA and the dots, with
// room to spare; the loop stops at the last dot well before this.
const MAX_TABS = 40

/** Waits for the cards' slide and fade to finish, so opacity and position are final. */
async function settle(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)))
}

/** Focuses a goal by its dot, then lets the carousel settle. */
async function moveTo(page: Page, goal: string) {
  await page.getByRole('button', { name: `Go to ${goal}` }).click()
  await settle(page)
}

interface FocusReading {
  label: string
  /** The product of the element's and its ancestors' opacity: what the eye sees. */
  opacity: number
  box: { left: number; right: number; top: number; bottom: number }
  /** The carousel stage's box when the focused element is a card in it, which clips anything outside. */
  stage: { left: number; right: number } | null
}

/** What is focused now, how opaque it really is, and where it sits. */
async function readFocus(page: Page): Promise<FocusReading> {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!(element instanceof HTMLElement)) throw new Error('expected an element to have focus')
    let opacity = 1
    for (let node: Element | null = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity)
    const rect = element.getBoundingClientRect()
    const stage = element.closest('[data-testid="goal-carousel"]')?.getBoundingClientRect()
    return {
      label: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName,
      opacity,
      box: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      stage: stage ? { left: stage.left, right: stage.right } : null,
    }
  })
}

/**
 * Presses Tab, checks the element that takes focus is visible and unclipped,
 * and carries on until the last dot has had focus. Returns every label
 * focused, in order. Recursive rather than a loop, as each press has to wait
 * for the one before.
 */
async function tabOnUntilLastDot(page: Page, width: number, labels: string[]): Promise<string[]> {
  if (labels.length >= MAX_TABS) throw new Error(`never reached the last dot in ${MAX_TABS} presses: ${labels.join(', ')}`)

  await page.keyboard.press('Tab')
  const focus = await readFocus(page)

  expect(focus.opacity, `${focus.label}: visible`).toBeGreaterThan(0)
  expect(focus.box.left, `${focus.label}: left edge inside the viewport`).toBeGreaterThanOrEqual(0)
  expect(focus.box.right, `${focus.label}: right edge inside the viewport`).toBeLessThanOrEqual(width)
  expect(focus.box.top, `${focus.label}: top edge inside the viewport`).toBeGreaterThanOrEqual(0)
  expect(focus.box.bottom, `${focus.label}: bottom edge inside the viewport`).toBeLessThanOrEqual(HEIGHT)
  if (focus.stage) {
    // The stage clips sideways, so a card past its edge is cut off even
    // where the viewport would have room for it.
    expect(focus.box.left, `${focus.label}: not clipped by the stage's left edge`).toBeGreaterThanOrEqual(focus.stage.left)
    expect(focus.box.right, `${focus.label}: not clipped by the stage's right edge`).toBeLessThanOrEqual(focus.stage.right)
  }

  const focused = [...labels, focus.label]
  return focus.label === `Go to ${LAST_GOAL}` ? focused : tabOnUntilLastDot(page, width, focused)
}

/**
 * Tabs from the page's top through the goal picker, up to and including the
 * last dot, checking every element that takes focus on the way. Returns the
 * labels focused, in order.
 */
async function tabThroughPicker(page: Page, width: number): Promise<string[]> {
  // Start from the very top of the document, as a keyboard user arriving
  // would. Blurring the dot just clicked isn't enough: Chromium would carry on
  // tabbing from where it was, so the body takes focus for a moment instead.
  await page.evaluate(() => {
    window.scrollTo(0, 0)
    document.body.tabIndex = -1
    document.body.focus()
    document.body.removeAttribute('tabindex')
  })

  return tabOnUntilLastDot(page, width, [])
}

/**
 * Reads which dot is current, then presses Enter on the focused "Next goal"
 * arrow, `remaining` times over. Returns the current dot's label before each
 * press. Recursive, as each press has to wait for the one before.
 */
async function walkWithEnter(page: Page, remaining: number, seen: string[]): Promise<string[]> {
  if (remaining === 0) return seen
  const label = (await page.locator('button[aria-current="true"][aria-label^="Go to "]').getAttribute('aria-label')) ?? ''
  await page.keyboard.press('Enter')
  return walkWithEnter(page, remaining - 1, [...seen, label])
}

for (const width of WIDTHS) {
  test.describe(`goal carousel keyboard focus at ${width}px`, () => {
    test.use({ viewport: { width, height: HEIGHT } })

    for (const goal of GOALS) {
      test(`Tab never lands on a faded or clipped card with ${goal} at the front`, async ({ page }) => {
        await page.goto('/')
        await moveTo(page, goal)

        const labels = await tabThroughPicker(page, width)

        // The front card is always reachable, being the carousel's main
        // control, unless it is a "Soon" goal, which is disabled at the front.
        if (goal === 'Mortgage') expect(labels).not.toContain('Mortgage (coming soon)')
        else expect(labels).toContain(`Continue with ${goal}`)
        // And the way on to every other goal is still in the tab order.
        for (const control of ['Previous goal', 'Next goal', ...GOALS.map((name) => `Go to ${name}`)]) {
          expect(labels).toContain(control)
        }
      })
    }

    test('every goal can be reached and selected by keyboard alone', async ({ page }) => {
      await page.goto('/')
      await moveTo(page, 'Vehicle')

      // Walk the whole carousel with the "Next goal" arrow, from the keyboard.
      await page.getByRole('button', { name: 'Next goal' }).focus()
      expect(await walkWithEnter(page, 6, [])).toEqual([
        'Go to Vehicle',
        'Go to Holiday',
        'Go to Emergency fund',
        'Go to Luxury item',
        'Go to Big purchase',
        'Go to Mortgage',
      ])

      // Then pick one with its dot and start it, all from the keyboard.
      await page.getByRole('button', { name: 'Go to Luxury item' }).focus()
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: 'Get started with Luxury item', exact: true }).focus()
      await page.keyboard.press('Enter')
      await expect(page.getByPlaceholder('e.g. Omega watch')).toBeVisible()
    })
  })
}
