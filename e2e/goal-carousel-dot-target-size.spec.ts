import { test, expect, type Page } from '@playwright/test'

// WCAG 2.2 SC 2.5.8 Target Size (Minimum), AA, for the goal carousel's dots
// (#395). The pill used to be the button itself: 8×8px, or 22×8px when active,
// with left edges 16px apart, so 24px circles centred on neighbours overlapped
// and the spacing exception didn't apply either. Each button is now at least
// 24px square with the pill centred inside, the pattern ProgressRail adopted
// in #286 (see progress-rail-target-size.spec.ts).
//
// Sizes only exist once a browser has laid the page out, so they are measured
// here. GoalPickerStep.test.tsx pins the styling that produces them, and the
// `aria-current` marking that follows the carousel.

/** WCAG 2.2 SC 2.5.8's minimum, and the value of `--target-size-min`. */
const MIN_TARGET = 24
const GOAL_NAMES = ['Vehicle', 'Holiday', 'Emergency fund', 'Luxury item', 'Big purchase', 'Mortgage']

type Rect = { x: number; y: number; width: number; height: number }

/** Every dot's label and bounding box, read in one pass. */
async function dotBoxes(page: Page): Promise<{ label: string; box: Rect }[]> {
  await expect(page.getByRole('button', { name: /^Go to / })).toHaveCount(GOAL_NAMES.length)
  return Promise.all(
    GOAL_NAMES.map(async (name) => {
      const box = await page.getByRole('button', { name: `Go to ${name}` }).boundingBox()
      if (!box) throw new Error(`expected the ${name} dot to be laid out`)
      return { label: name, box }
    }),
  )
}

/** Each box is big enough to be a target, and no two of them overlap. */
function expectTargetsAreBigAndSeparate(measured: { label: string; box: Rect }[]) {
  for (const { label, box } of measured) {
    expect(box.width, `${label}: target width`).toBeGreaterThanOrEqual(MIN_TARGET)
    expect(box.height, `${label}: target height`).toBeGreaterThanOrEqual(MIN_TARGET)
  }
  // The dots are a single row, so neighbours can only overlap sideways.
  for (let i = 1; i < measured.length; i += 1) {
    const previous = measured[i - 1]
    const current = measured[i]
    expect(current.box.x, `${current.label} starts after ${previous.label}`).toBeGreaterThanOrEqual(previous.box.x + previous.box.width)
  }
}

/** The visible pill inside a dot's button. */
function pill(page: Page, name: string) {
  return page.getByRole('button', { name: `Go to ${name}` }).locator('> span')
}

/** The pill's computed transition, as the browser resolves its token. */
async function pillTransition(page: Page) {
  return pill(page, 'Vehicle').evaluate((element) => {
    const style = getComputedStyle(element)
    return { property: style.transitionProperty, duration: style.transitionDuration }
  })
}

for (const width of [320, 390, 1280]) {
  test.describe(`goal carousel dots at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('every dot is at least 24×24px, with no two hit areas overlapping', async ({ page }) => {
      await page.goto('/')
      expectTargetsAreBigAndSeparate(await dotBoxes(page))
    })

    test('the sizes still hold with the wide active pill elsewhere in the row', async ({ page }) => {
      await page.goto('/')
      await page.getByRole('button', { name: 'Go to Luxury item' }).click()
      await expect(page.getByRole('button', { name: 'Go to Luxury item' })).toHaveAttribute('aria-current', 'true')

      expectTargetsAreBigAndSeparate(await dotBoxes(page))
    })

    test('clicking a dot away from its pill still moves the carousel', async ({ page }) => {
      await page.goto('/')
      const dot = page.getByRole('button', { name: 'Go to Big purchase' })

      // The top-left corner of the hit area: inside the button, but clear of
      // the 8px pill centred in it. On dev there was no button here to hit.
      await dot.click({ position: { x: 1, y: 1 } })
      await expect(dot).toHaveAttribute('aria-current', 'true')
      await expect(page.getByRole('button', { name: 'Get started with Big purchase', exact: true })).toBeVisible()
    })

    test('the dot row does not make the page scroll sideways', async ({ page }) => {
      await page.goto('/')
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow).toBeLessThanOrEqual(0)
    })
  })
}

for (const theme of ['dark', 'light'] as const) {
  test.describe(`goal carousel dot pills (${theme} theme)`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme })
    })

    test('look as they did: 8px dots and a 22px active pill, filled in their own colours', async ({ page }) => {
      await page.goto('/')
      const active = pill(page, 'Vehicle')
      const inactive = pill(page, 'Holiday')
      const [activeBox, inactiveBox] = await Promise.all([active.boundingBox(), inactive.boundingBox()])
      if (!activeBox || !inactiveBox) throw new Error('expected both pills to be laid out')

      expect([activeBox.width, activeBox.height]).toEqual([22, 8])
      expect([inactiveBox.width, inactiveBox.height]).toEqual([8, 8])
      // The pill is smaller than the target around it — the point of #395.
      expect(activeBox.height).toBeLessThan(MIN_TARGET)

      // Painted, and differently for the active one, in either theme.
      const [activeColour, inactiveColour] = await Promise.all(
        [active, inactive].map((locator) => locator.evaluate((element) => getComputedStyle(element).backgroundColor)),
      )
      expect(activeColour).not.toBe('rgba(0, 0, 0, 0)')
      expect(inactiveColour).not.toBe('rgba(0, 0, 0, 0)')
      expect(activeColour).not.toBe(inactiveColour)
    })
  })
}

test.describe('goal carousel dot pill motion', () => {
  test('stretches into the active pill instantly under reduced motion', async ({ page }) => {
    // The project emulates reduced motion for every spec.
    await page.goto('/')
    const { property, duration } = await pillTransition(page)
    expect(property).toBe('width, background')
    for (const part of duration.split(', ')) expect(Number.parseFloat(part)).toBeLessThan(0.001)
  })

  test.describe('with full motion', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } })

    test('keeps the 0.3s stretch', async ({ page }) => {
      await page.goto('/')
      expect(await pillTransition(page)).toEqual({ property: 'width, background', duration: '0.3s, 0.3s' })
    })
  })
})
