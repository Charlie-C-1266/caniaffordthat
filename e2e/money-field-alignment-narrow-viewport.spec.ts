import { test, expect, type Page } from '@playwright/test'

/*
 * #398. The two-column money-field grids set no alignment, so each field sat
 * straight under however tall its own label was. On a phone — where one label
 * wraps and the one beside it doesn't — the pair of inputs ended up about 17px
 * out of line, each underline and £ figure at a different height. Desktop
 * never showed it, because at 768px neither label wraps.
 *
 * Measured rather than asserted on the style, because the bug was the layout's
 * doing: jsdom lays nothing out, so this has to be a real browser.
 */

const PHONE_WIDTHS = [320, 390, 430] as const
const DESKTOP_WIDTH = 768

/** Sub-pixel layout rounding only; the bug was ~17px. */
const TOLERANCE = 1

/**
 * The progress rail's Budget button. Found by its aria-label rather than by
 * role and name, because the result card's own view toggle has a "Budget"
 * button too and this link reaches a result.
 */
const budgetStep = (page: Page) => page.getByLabel('Budget', { exact: true })

/** A shared link that lands on a budget with every outgoing label in play. */
const BUDGET_LINK = '/?goalId=big&mode=save&saveFlavor=duration&itemPrice=10000&takeHome=2500&housing=900'

/**
 * The tops of every money input on the page, grouped by the grid row they sit
 * in. Rows are keyed by the grid each input belongs to plus its own row, so a
 * field alone on a last row is simply a group of one.
 */
async function rowTops(page: Page): Promise<number[][]> {
  return page.evaluate(() => {
    const rows = new Map<string, number[]>()
    for (const input of document.querySelectorAll<HTMLInputElement>('input[type="number"]')) {
      const grid = input.closest<HTMLElement>('div[style*="grid"]')
      if (!grid) continue
      const box = input.getBoundingClientRect()
      const gridBox = grid.getBoundingClientRect()
      // Which grid, and which row of it — rounded, so two inputs meant to be
      // on one row group together even when they are a pixel apart.
      const key = `${[...document.querySelectorAll('div[style*="grid"]')].indexOf(grid)}:${Math.round((box.top - gridBox.top) / 40)}`
      rows.set(key, [...(rows.get(key) ?? []), box.top])
    }
    return [...rows.values()]
  })
}

/** Every pair of inputs side by side has the same top. */
async function expectRowsAligned(page: Page, atLeastRows: number) {
  const rows = await rowTops(page)
  const pairs = rows.filter((tops) => tops.length > 1)
  expect(pairs.length, 'no side-by-side pairs were found to measure').toBeGreaterThanOrEqual(atLeastRows)
  for (const tops of pairs) {
    expect(Math.max(...tops) - Math.min(...tops), `tops ${tops.join(', ')}`).toBeLessThanOrEqual(TOLERANCE)
  }
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`money fields side by side (${colorScheme} theme)`, () => {
    for (const width of PHONE_WIDTHS) {
      test(`line up on the Budget step at ${width}px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme })
        await page.setViewportSize({ width, height: 900 })
        await page.goto(BUDGET_LINK)
        await budgetStep(page).click()
        await page.getByLabel('Take-home pay / month').waitFor()

        // The outgoings grid's rows plus the "already putting away" pair.
        await expectRowsAligned(page, 3)
      })

      test(`line up on the emergency fund's essentials at ${width}px`, async ({ page }) => {
        await page.emulateMedia({ colorScheme })
        await page.setViewportSize({ width, height: 900 })
        await page.goto('/?goalId=emergency&takeHome=2500&housing=900')

        await page.getByRole('slider', { name: 'Months of cover' }).waitFor()
        await expectRowsAligned(page, 2)
      })
    }
  })
}

test.describe('money fields side by side with a caption or a hint', () => {
  test('the savings-rate caption does not pull its pair out of line', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 })
    // A regular saving is what makes the caption appear.
    await page.goto(`${BUDGET_LINK}&savingsMonthly=300`)
    await budgetStep(page).click()
    await expect(page.getByText(/of your take-home pay\./)).toBeVisible()

    await expectRowsAligned(page, 3)
  })

  test('nothing overlaps, caption and hints included', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 })
    await page.goto(`${BUDGET_LINK}&savingsMonthly=300`)
    await budgetStep(page).click()
    await expect(page.getByText(/of your take-home pay\./)).toBeVisible()

    // The caption sits below its field, not across it.
    const overlap = await page.evaluate(() => {
      const caption = [...document.querySelectorAll('div')].find(
        (el) => /of your take-home pay\./.test(el.textContent ?? '') && el.children.length === 0,
      )
      const inputs = [...document.querySelectorAll('input[type="number"]')]
      if (!caption) return null
      const c = caption.getBoundingClientRect()
      return inputs.some((input) => {
        const b = input.getBoundingClientRect()
        return Math.min(b.bottom, c.bottom) - Math.max(b.top, c.top) > 1 && Math.min(b.right, c.right) - Math.max(b.left, c.left) > 1
      })
    })
    expect(overlap).toBe(false)

    // And the page still doesn't scroll sideways.
    const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(pageOverflow).toBeLessThanOrEqual(0)
  })
})

test.describe('money fields on desktop', () => {
  test('are unchanged at 768px, where they already lined up', async ({ page }) => {
    await page.setViewportSize({ width: DESKTOP_WIDTH, height: 900 })
    await page.goto(BUDGET_LINK)
    await budgetStep(page).click()
    await page.getByLabel('Take-home pay / month').waitFor()

    await expectRowsAligned(page, 3)
  })
})
