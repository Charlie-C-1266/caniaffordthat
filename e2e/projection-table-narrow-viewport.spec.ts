import { test, expect, type Page } from '@playwright/test'

// #397: on a phone the result's Table view cut off its last column — at 320
// and 390px "% of goal" sat wholly out of view, at 430px mostly — with
// nothing to show the table scrolled sideways. Its scroll box also had no
// name, no role and no tab stop, so a keyboard user might not reach it at all.

/** The repro from the issue: a £3,000 holiday saved for over 12 months. */
const HOLIDAY = '/?goalId=holiday&mode=save&saveFlavor=goal&itemPrice=3000&takeHome=2200&goalMonths=12'

/** The plans to fit, as `[description, link, value heading, rows]`. A plan longer than 24 months is charted, and tabulated, to month 24. */
const PLANS = [
  ['the 12-month holiday from the issue', HOLIDAY, 'Saved', 13],
  ['a one-month plan', '/?goalId=holiday&mode=save&saveFlavor=goal&itemPrice=300&takeHome=2200&goalMonths=1', 'Saved', 2],
  ['a 60-month plan', '/?goalId=big&mode=save&saveFlavor=goal&itemPrice=99999&takeHome=5000&goalMonths=60', 'Saved', 25],
  ['a finance plan', '/?goalId=big&mode=monthly&itemPrice=25000&takeHome=4000&term=48&growth=9.9', 'Repaid', 25],
] as const

const SCROLLER_NAME = 'Month-by-month projection'

/** Opens a share link, jumps to the result and switches it to the Table view. */
async function openTable(page: Page, url: string) {
  await page.goto(url)
  await page.getByLabel('Step progress').getByRole('button', { name: 'Result', exact: true }).click()
  await page.getByText('Copy result link').waitFor()
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  await expect(page.getByRole('table')).toBeVisible()
}

/** Every header and cell's horizontal extent against the scroller's visible width, in one read. */
async function measureTable(page: Page) {
  return page.getByRole('table').evaluate((table) => {
    const scroller = table.parentElement
    if (!scroller) throw new Error('expected the table to sit in a scroller')
    const box = scroller.getBoundingClientRect()
    const left = box.left + scroller.clientLeft
    const right = left + scroller.clientWidth
    const cells = Array.from(table.querySelectorAll('th, td')).map((cell) => {
      const rect = cell.getBoundingClientRect()
      return { text: cell.textContent ?? '', left: rect.left, right: rect.right }
    })
    return {
      scrollWidth: scroller.scrollWidth,
      clientWidth: scroller.clientWidth,
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
      left,
      right,
      cells,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
}

for (const theme of ['dark', 'light'] as const) {
  for (const width of [320, 390, 430, 1280]) {
    test.describe(`the projection table at ${width}px (${theme} theme)`, () => {
      test.use({ viewport: { width, height: 900 }, colorScheme: theme })

      for (const [description, url, valueHeading, rows] of PLANS) {
        test(`shows every column of ${description} without scrolling sideways`, async ({ page }) => {
          await openTable(page, url)
          await expect(page.getByRole('columnheader', { name: valueHeading })).toBeVisible()
          await expect(page.getByRole('columnheader', { name: '% of goal' })).toBeVisible()
          // The header row plus one per month, "Now" included.
          await expect(page.getByRole('row')).toHaveCount(rows + 1)

          const m = await measureTable(page)
          expect(m.scrollWidth, 'scroller scrollWidth').toBeLessThanOrEqual(m.clientWidth)
          // 4 headings and 4 cells a row.
          expect(m.cells).toHaveLength((rows + 1) * 4)
          for (const cell of m.cells) {
            expect(cell.left, `"${cell.text}" starts inside the scroller`).toBeGreaterThanOrEqual(m.left - 0.5)
            expect(cell.right, `"${cell.text}" ends inside the scroller`).toBeLessThanOrEqual(m.right + 0.5)
          }
          expect(m.pageOverflow).toBeLessThanOrEqual(0)
        })
      }
    })
  }
}

test.describe('the projection table scroller on a phone', () => {
  test.use({ viewport: { width: 320, height: 900 } })

  test('is a named region reached with Tab, and scrolls with the arrow keys', async ({ page }) => {
    await openTable(page, HOLIDAY)
    const region = page.getByRole('region', { name: SCROLLER_NAME })
    await expect(region).toHaveAttribute('tabindex', '0')

    // The next stop after the view toggle's "Table" button.
    await page.getByRole('button', { name: 'Table', exact: true }).focus()
    await page.keyboard.press('Tab')
    await expect(region).toBeFocused()

    expect(await region.evaluate((element) => element.scrollTop)).toBe(0)
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => region.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  })

  test('adds no tab stop for a one-month plan, which has nothing to scroll to', async ({ page }) => {
    await openTable(page, PLANS[1][1])
    const m = await measureTable(page)

    expect(m.scrollHeight).toBeLessThanOrEqual(m.clientHeight)
    await expect(page.getByRole('region', { name: SCROLLER_NAME })).toHaveCount(0)
  })

  test('shows the full month to anyone who points at an abbreviated date', async ({ page }) => {
    await openTable(page, HOLIDAY)
    const firstDate = page.getByRole('row').nth(1).locator('abbr')

    // "Dec 2026" on screen, "December 2026" in its title.
    const [shown, title] = await Promise.all([firstDate.textContent(), firstDate.getAttribute('title')])
    expect(title?.startsWith(shown?.split(' ')[0] ?? '?')).toBe(true)
    expect(title?.split(' ')[1]).toBe(shown?.split(' ')[1])
  })
})
