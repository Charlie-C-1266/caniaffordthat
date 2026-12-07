import { test, expect, type Locator, type Page } from '@playwright/test'

// #398: on a phone, one label in a two-column money grid can wrap onto two
// lines while the one beside it doesn't. Each field used to stack its input
// straight under its own label, so the two inputs (underline, "£" and value)
// sat about 17px out of line. These measure every pair of inputs side by side
// on the Budget step's two groups and the emergency fund's essentials grid.

const PHONE_WIDTHS = [320, 390, 430] as const
const THEMES = ['dark', 'light'] as const

/** A Big purchase run with a regular saving, so the savings-rate caption shows under its field. */
const BUDGET_LINK = '/?goalId=big&mode=save&saveFlavor=duration&itemPrice=10000&takeHome=2500&housing=900&savingsMonthly=300'
const EMERGENCY_LINK = '/?goalId=emergency&takeHome=2200'

/** The five outgoings, in grid order: two pairs and Debt repayments alone on the last row. */
const OUTGOING_ROWS = [
  ['Housing (rent/mortgage)', 'Utilities & bills'],
  ['Groceries & everyday spend', 'Transport'],
  ['Debt repayments'],
] as const
const PUTTING_AWAY_ROW = ['Regular saving & investing', 'Already saved towards this'] as const
const SAVING_RATE_CAPTION = "That's 12% of your take-home pay."

interface Box {
  top: number
  bottom: number
  left: number
  right: number
}

/**
 * Each element's box in page coordinates, all read in one go: reading them
 * one at a time let the page scroll in between, which skewed one against
 * another.
 */
async function boxesOf(page: Page, locators: readonly Locator[]): Promise<Box[]> {
  const handles = await Promise.all(locators.map((locator) => locator.elementHandle()))
  return page.evaluate(
    (elements) =>
      elements.map((element) => {
        if (element === null) throw new Error('expected every element to be rendered')
        const rect = element.getBoundingClientRect()
        return { top: rect.top + scrollY, bottom: rect.bottom + scrollY, left: rect.left, right: rect.right }
      }),
    handles,
  )
}

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true })

/** Each row's inputs start level, and each row sits wholly below the one above it. */
async function expectRowsAligned(page: Page, rows: readonly (readonly string[])[]) {
  const boxes = await boxesOf(
    page,
    rows.flat().map((label) => field(page, label)),
  )
  let previousBottom = Number.NEGATIVE_INFINITY
  for (const row of rows) {
    const rowBoxes = boxes.splice(0, row.length)
    const tops = rowBoxes.map((box) => box.top)
    for (const top of tops) expect(Math.abs(top - tops[0]), `${row.join(' / ')} inputs start level`).toBeLessThanOrEqual(1)
    expect(Math.min(...tops), `${row[0]} sits below the row above`).toBeGreaterThan(previousBottom)
    previousBottom = Math.max(...rowBoxes.map((box) => box.bottom))
  }
}

for (const theme of THEMES) {
  for (const width of PHONE_WIDTHS) {
    test.describe(`money field grids at ${width}px (${theme} theme)`, () => {
      test.use({ viewport: { width, height: 900 }, colorScheme: theme })

      test("the Budget step's outgoings and putting-away inputs line up in pairs", async ({ page }) => {
        await page.goto(BUDGET_LINK)
        await expectRowsAligned(page, OUTGOING_ROWS)
        await expectRowsAligned(page, [PUTTING_AWAY_ROW])
      })

      test('the savings-rate caption sits under its input without overlapping anything', async ({ page }) => {
        await page.goto(BUDGET_LINK)
        const [input, neighbour, caption, helper] = await boxesOf(page, [
          field(page, PUTTING_AWAY_ROW[0]),
          field(page, PUTTING_AWAY_ROW[1]),
          page.getByText(SAVING_RATE_CAPTION),
          page.getByText('Adjust anything that applies'),
        ])

        expect(caption.top).toBeGreaterThanOrEqual(input.bottom)
        // In its own column, so it can't run into the field beside it.
        expect(caption.right).toBeLessThanOrEqual(neighbour.left)
        expect(helper.top).toBeGreaterThanOrEqual(caption.bottom)
      })

      test("the emergency fund's essentials line up in pairs", async ({ page }) => {
        await page.goto(EMERGENCY_LINK)
        await expectRowsAligned(page, OUTGOING_ROWS)
      })
    })
  }
}
