import { test, expect, type Locator, type Page } from '@playwright/test'
import { waitForScrollToSettle } from './helpers'

// #345: InfoHint centres its tooltip above the "?", and on a phone a hint near
// either edge of the screen used to run past it. On the left the text was cut
// off (the page can't scroll left); on the right the page gained sideways
// scroll while the hint was open. These open real hints near each edge, by
// each way a hint opens, and measure the tooltip against the viewport.
//
// The arithmetic is unit tested in src/lib/tooltipShift.test.ts and the wiring
// in src/components/InfoHint.test.tsx; only a real browser can show where the
// tooltip actually lands.

const WIDTHS = [320, 360, 390] as const
const METHODS = ['focus', 'hover', 'tap'] as const
type Method = (typeof METHODS)[number]

interface HintCase {
  /** Which edge of a phone screen the "?" sits near. */
  edge: 'left' | 'right'
  name: string
  /** A share link that lands on the hint's flow. */
  url: string
  /** The hint's "?" button. */
  locate: (page: Page) => Locator
}

const HINTS: readonly HintCase[] = [
  {
    // Budget step: the "?" beside "Regular saving & investing" (LabeledMoneyField).
    edge: 'left',
    name: 'Regular saving & investing',
    url: '/?goalId=big&mode=save&saveFlavor=goal&itemPrice=1200',
    locate: (page) => page.locator('label', { hasText: 'Regular saving & investing' }).getByRole('button'),
  },
  {
    // Vehicle "Paying for it" step: the PCP final payment (GMFV) "?".
    edge: 'right',
    name: 'PCP final payment',
    url: '/?goalId=car&itemPrice=22000',
    locate: (page) => page.getByRole('button', { name: /^On a PCP the lender guarantees/ }),
  },
  {
    // The emergency fund's goal hint, beside its Details heading. Also near the
    // right edge, but on a flow without the vehicle "How are you buying it?"
    // chips, so #339's own overflow at 320px can't mask the result.
    edge: 'right',
    name: 'emergency fund goal',
    url: '/?goalId=emergency',
    locate: (page) => page.getByRole('button', { name: /^A common rule of thumb is 3–6 months/ }),
  },
]

/** Opens the hint the way a keyboard, mouse or touchscreen user would. */
async function openHint(hint: Locator, method: Method) {
  if (method === 'focus') await hint.focus()
  else if (method === 'hover') await hint.hover()
  else await hint.tap()
}

/** The open tooltip's horizontal extent and the page's sideways overflow, read together. */
async function measure(page: Page) {
  const tooltip = page.getByRole('tooltip')
  await expect(tooltip).toHaveCount(1)
  return tooltip.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    const root = document.documentElement
    return {
      left: rect.left,
      right: rect.right,
      innerWidth: window.innerWidth,
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
    }
  })
}

test.describe('InfoHint tooltip on a phone stays on screen', () => {
  // A touchscreen, so tap() can send real touch events; focus and hover work
  // the same with or without one.
  test.use({ hasTouch: true })

  for (const width of WIDTHS) {
    for (const hintCase of HINTS) {
      for (const method of METHODS) {
        test(`${hintCase.name} (${hintCase.edge} edge) at ${width}px, opened by ${method}`, async ({ page }) => {
          await page.setViewportSize({ width, height: 800 })
          await page.goto(hintCase.url)
          const hint = hintCase.locate(page)
          await hint.scrollIntoViewIfNeeded()
          await waitForScrollToSettle(page)
          await expect(hint).toHaveAttribute('aria-expanded', 'false')

          await openHint(hint, method)
          await expect(hint).toHaveAttribute('aria-expanded', 'true')

          const m = await measure(page)
          expect(m.left, 'the tooltip runs off the left edge').toBeGreaterThanOrEqual(0)
          expect(m.right, 'the tooltip runs off the right edge').toBeLessThanOrEqual(m.innerWidth)
          expect(m.scrollWidth, 'the open tooltip makes the page scroll sideways').toBe(m.clientWidth)
        })
      }
    }
  }
})

test.describe('InfoHint tooltip on a desktop', () => {
  for (const hintCase of HINTS) {
    test(`${hintCase.name} is still centred on its "?" at 1280px`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.goto(hintCase.url)
      const hint = hintCase.locate(page)
      await waitForScrollToSettle(page)
      await hint.focus()

      const tooltip = page.getByRole('tooltip')
      await expect(tooltip).toHaveCount(1)
      const [hintBox, tooltipBox] = await Promise.all([hint.boundingBox(), tooltip.boundingBox()])
      expect(hintBox).not.toBeNull()
      expect(tooltipBox).not.toBeNull()
      const hintCentre = hintBox!.x + hintBox!.width / 2
      const tooltipCentre = tooltipBox!.x + tooltipBox!.width / 2
      expect(Math.abs(tooltipCentre - hintCentre)).toBeLessThanOrEqual(1)
    })
  }
})
