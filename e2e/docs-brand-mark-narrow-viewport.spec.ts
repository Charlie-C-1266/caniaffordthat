import { test, expect } from '@playwright/test'

/*
 * #411. The docs pages' brand square sits beside a wordmark that never wraps,
 * and it was a flex item with the default `flex-shrink: 1`. On a phone the row
 * ran out of room and the browser took it out of the square instead: 14x20px
 * at 320px, widening back to a real square only at 768px. The calculator's own
 * BrandMark has always set `flexShrink: 0`; this header had drifted from it.
 *
 * Measured in the browser rather than asserted on the style, because the bug
 * was the layout's doing: the inline width was already 20px.
 */

const DOCS_PAGES = ['/methodology/vehicle/', '/methodology/salary/', '/sources/'] as const

// The widths the issue measured, plus a desktop width that was never affected.
const PHONE_WIDTHS = [320, 360, 390] as const

const MARK_SIZE = 20
// Sub-pixel layout rounding only; the bug was 6px of squashing at 320px.
const TOLERANCE = 0.5

/** The coloured square inside the header's link home — the first span in it. */
const brandMark = (page: import('@playwright/test').Page) => page.locator('header a[href="/"] span').first()

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`docs brand mark (${colorScheme} theme)`, () => {
    for (const width of PHONE_WIDTHS) {
      for (const path of DOCS_PAGES) {
        test(`stays square at ${width}px on ${path}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme })
          await page.setViewportSize({ width, height: 800 })
          await page.goto(path)

          const box = await brandMark(page).boundingBox()
          expect(box).not.toBeNull()
          expect(box?.width).toBeCloseTo(MARK_SIZE, 1)
          expect(box?.height).toBeCloseTo(MARK_SIZE, 1)
          // Square, not just the right height — the failure was width-only.
          expect(Math.abs((box?.width ?? 0) - (box?.height ?? 0))).toBeLessThanOrEqual(TOLERANCE)
        })
      }
    }
  })
}

test.describe('docs brand mark on desktop', () => {
  for (const path of DOCS_PAGES) {
    test(`is unchanged at 1280px on ${path}`, async ({ page }) => {
      await page.goto(path)

      const box = await brandMark(page).boundingBox()
      expect(box?.width).toBeCloseTo(MARK_SIZE, 1)
      expect(box?.height).toBeCloseTo(MARK_SIZE, 1)
    })
  }

  test('matches the calculator header, which never had the problem', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto('/')
    const calculatorMark = await page.getByTestId('brand-mark').locator('div').first().boundingBox()

    await page.goto('/sources/')
    const docsMark = await brandMark(page).boundingBox()

    expect(docsMark?.width).toBeCloseTo(calculatorMark?.width ?? 0, 1)
    expect(docsMark?.height).toBeCloseTo(calculatorMark?.height ?? 0, 1)
  })
})
