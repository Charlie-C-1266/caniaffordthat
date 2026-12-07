import { test, expect, type Locator, type Page } from '@playwright/test'
import { ITEM_NAME_MAX_LENGTH } from '../src/lib/fields'

// #355: the free-text breakdown rows — the standard card's GOAL and the
// vehicle card's CAR, both `<name> — £<price>` — broke on a phone with
// ordinary item names. A long value squashed the label below its own width,
// so it read `GOALDining table and six chairs` with no gap, and a name with
// no break in it (a pasted URL) ran past the box and was cut off by the
// card. These load share links with real names and measure the rows.

/** The 12px gap BreakdownRow sets, less half a pixel of slack for sub-pixel layout. */
const MIN_GAP = 11.5

/** A sixty-character name with spaces, and one without: the most a link can carry. */
const LONG_SPACED = 'Handmade oak dining table with six matching upholstered seat'
const LONG_UNSPACED = 'Handmadeoakdiningtablewithsixmatchingupholsteredchairsandabe'

/** The names to try, as `[description, name]`. An empty name falls back to the goal's own name. */
const NAMES: readonly (readonly [string, string])[] = [
  ['a short name', 'Sofa'],
  ['a two-word name', 'Holiday to Japan'],
  ['a five-word name', 'Dining table and six chairs'],
  ['a product name', 'MacBook Pro 14-inch M5 Max'],
  ['a sixty-character name with spaces', LONG_SPACED],
  ['a sixty-character name with no spaces', LONG_UNSPACED],
  ['a pasted URL', 'https://www.johnlewis.com/samsung-qe65s95d-oled'],
  ['an empty name', ''],
  ['a name in emoji and Japanese', '🛋️🪑🛏️ 日本の新しいソファとダイニングテーブル'],
]

/** The two free-text rows: the box each sits in, its label, and the share link that shows it. */
const FLOWS = [
  {
    row: 'GOAL',
    box: 'Plan breakdown',
    fallback: 'Big purchase',
    link: (name: string) => `/?goalId=big&mode=save&saveFlavor=duration&itemPrice=12500&takeHome=2400&itemName=${encodeURIComponent(name)}`,
  },
  {
    row: 'CAR',
    box: 'The deal',
    fallback: 'Vehicle',
    link: (name: string) => `/?goalId=car&vehicleMethod=hp&itemPrice=12500&takeHome=2400&itemName=${encodeURIComponent(name)}`,
  },
] as const

/** Opens a share link and jumps to the result. */
async function openResult(page: Page, url: string) {
  await page.goto(url)
  await page.getByLabel('Step progress').getByRole('button', { name: 'Result', exact: true }).click()
  await page.getByText('Copy result link').waitFor()
}

/**
 * One read of a row found by its visible label inside a named box: the
 * label's and value's boxes and scroll sizes, and the box's content edges.
 */
async function measureRow(box: Locator, label: string) {
  return box.getByText(label, { exact: true }).evaluate((labelSpan) => {
    const value = labelSpan.nextElementSibling
    const container = labelSpan.parentElement?.parentElement
    if (!(value instanceof HTMLElement) || !container) throw new Error('expected a label/value row inside a box')
    const boxStyle = getComputedStyle(container)
    const boxRect = container.getBoundingClientRect()
    const l = labelSpan.getBoundingClientRect()
    const v = value.getBoundingClientRect()
    return {
      valueText: value.textContent ?? '',
      labelScrollWidth: labelSpan.scrollWidth,
      labelClientWidth: labelSpan.clientWidth,
      labelRight: l.right,
      labelTop: l.top,
      valueLeft: v.left,
      valueRight: v.right,
      valueTop: v.top,
      valueScrollWidth: value.scrollWidth,
      valueClientWidth: value.clientWidth,
      contentLeft: boxRect.left + parseFloat(boxStyle.paddingLeft),
      contentRight: boxRect.right - parseFloat(boxStyle.paddingRight),
    }
  })
}

test('the sixty-character names are the longest a link can carry', () => {
  // So the "at the limit" cases really are at it, not one short.
  expect(LONG_SPACED).toHaveLength(ITEM_NAME_MAX_LENGTH)
  expect(LONG_UNSPACED).toHaveLength(ITEM_NAME_MAX_LENGTH)
})

for (const width of [320, 360, 375, 414, 1280]) {
  test.describe(`free-text breakdown rows at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    for (const flow of FLOWS) {
      for (const [description, name] of NAMES) {
        test(`the ${flow.row} row keeps its label whole and its value inside the box, with ${description}`, async ({ page }) => {
          await openResult(page, flow.link(name))
          const box = page.getByRole('group', { name: flow.box, exact: true })
          const m = await measureRow(box, flow.row)

          // The name arrived, or the goal's own name stood in for an empty one.
          expect(m.valueText, 'value text').toContain(name === '' ? flow.fallback : name)

          // The label is never squashed below its own width…
          expect(m.labelScrollWidth, 'label scrollWidth').toBeLessThanOrEqual(m.labelClientWidth)
          // …and the value starts at least the gap clear of it, on the same line.
          expect(m.valueTop, 'value beside its label').toBeLessThan(m.labelTop + 1)
          expect(m.valueLeft - m.labelRight, 'gap between label and value').toBeGreaterThanOrEqual(MIN_GAP)

          // The value never paints outside the box, however unbreakable the name.
          expect(m.valueRight, 'value ends inside the box').toBeLessThanOrEqual(m.contentRight + 0.5)
          expect(m.valueScrollWidth, 'value scrollWidth').toBeLessThanOrEqual(m.valueClientWidth)
        })
      }
    }
  })
}

// SalaryFlip's bottom line is the third free-text row. Its labels are long, so
// on a phone its value drops onto a line of its own rather than squeezing the
// label: the label must stay whole, on one line. Each link reaches one of the
// totals it can show, with a salary typed and with one estimated from take-home.
// ("MORE TAKE-HOME NEEDED" needs a take-home more than one salary gives, which
// no tax table in use produces; SalaryFlip.test.tsx renders it directly.)
const SALARY_FLIP_TOTALS = [
  ['YOU CAN COVER IT', '/?goalId=big&mode=save&saveFlavor=goal&itemPrice=1200&takeHomeMode=salary&grossSalary=60000&goalMonths=12'],
  ['PAY RISE NEEDED', '/?goalId=big&mode=save&saveFlavor=goal&itemPrice=50000&takeHomeMode=salary&grossSalary=20000&goalMonths=12'],
  ['YOU CAN COVER IT', '/?goalId=big&mode=save&saveFlavor=goal&itemPrice=1200&takeHome=2000&goalMonths=12'],
  ['PAY RISE NEEDED', '/?goalId=big&mode=save&saveFlavor=goal&itemPrice=50000&takeHome=1500&goalMonths=12'],
] as const

for (const width of [320, 360]) {
  test.describe(`the salary flip's bottom line at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    for (const [label, url] of SALARY_FLIP_TOTALS) {
      test(`shows "${label}" whole on one line, with its value inside the box (${url.includes('grossSalary') ? 'salary typed' : 'salary estimated'})`, async ({
        page,
      }) => {
        await openResult(page, url)
        const box = page.getByRole('group', { name: 'Salary breakdown', exact: true })
        const [total, oneLine] = await Promise.all([
          box.getByText(label, { exact: true }).boundingBox(),
          // A one-line figure label in the same box is the yardstick for one line.
          box.getByText('SALARY NEEDED', { exact: true }).boundingBox(),
        ])
        if (!total || !oneLine) throw new Error('expected the salary flip rows to be laid out')
        expect(total.height, `${label} is on one line`).toBeLessThan(oneLine.height * 1.5)

        const m = await measureRow(box, label)
        expect(m.labelScrollWidth).toBeLessThanOrEqual(m.labelClientWidth)
        expect(m.labelRight).toBeLessThanOrEqual(m.contentRight + 0.5)
        expect(m.valueRight).toBeLessThanOrEqual(m.contentRight + 0.5)
        expect(m.valueScrollWidth).toBeLessThanOrEqual(m.valueClientWidth)
        // Beside the label with the gap, or on a line of its own below it.
        if (m.valueTop < m.labelTop + 1) expect(m.valueLeft - m.labelRight).toBeGreaterThanOrEqual(MIN_GAP)
      })
    }
  })
}
