import { test, expect, type Locator, type Page } from '@playwright/test'

// #379: every link that opens a new tab says so. Its accessible name ends with
// a visually-hidden "(opens in a new tab)", while what's on screen is the text
// it always showed (plus a small external-link icon, hidden from screen
// readers). Checked in a real browser, because jsdom loads no stylesheet and
// so can't tell a visually-hidden span from a visible one, and its own
// accessible-name code is not a browser's. (`innerText` can't tell either: it
// keeps clipped text, so the check measures the link instead.)

const WARNING = '(opens in a new tab)'

/** The narrowest width WCAG 1.4.10 Reflow is tested at. */
const REFLOW_WIDTH = 320

/**
 * How many visually-hidden warnings a link holds, and how far its box moves
 * when they are taken out: the warning should take up no room at all. Measured
 * by removing them and putting them back, so it compares the real link with
 * itself rather than with a copy.
 */
function hiddenWarningShift(link: Locator) {
  return link.evaluate((a) => {
    const before = a.getBoundingClientRect()
    const warnings = Array.from(a.querySelectorAll('.visually-hidden'))
    const places = warnings.map((el) => [el.parentNode, el.nextSibling] as const)
    for (const el of warnings) el.remove()
    const after = a.getBoundingClientRect()
    warnings.forEach((el, i) => places[i][0]?.insertBefore(el, places[i][1]))
    return { warnings: warnings.length, widthChange: after.width - before.width, heightChange: after.height - before.height }
  })
}

/** Checks each new-tab link's accessible name, visible text and the page's width at 320px. */
async function expectNewTabLinksWarn(page: Page, atLeast: number) {
  // Visible ones only: a link in a closed disclosure has no name to read yet.
  const links = await page.locator('a[target="_blank"]:visible').all()
  expect(links.length).toBeGreaterThanOrEqual(atLeast)

  await Promise.all(
    links.map(async (link) => {
      const href = (await link.getAttribute('href')) ?? ''
      // The visible text, then the warning as a separate word.
      await expect(link, href).toHaveAccessibleName(/\S \(opens in a new tab\)$/)
      // The warning is for assistive technology only: it takes up no room, so
      // the link is the same size with it or without it.
      expect(await hiddenWarningShift(link), href).toEqual({ warnings: 1, widthChange: 0, heightChange: 0 })
    }),
  )

  // Nothing pushes the page sideways at the narrowest width.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

test.describe('links that open a new tab say so (#379)', () => {
  test.use({ viewport: { width: REFLOW_WIDTH, height: 800 } })

  test('on a docs page', async ({ page }) => {
    await page.goto('/methodology/salary/')
    await expectNewTabLinksWarn(page, 10)

    // A citation inside a sentence still reads as its own text on screen.
    await expect(page.getByRole('link', { name: `NI ${WARNING}`, exact: true })).toHaveCount(1)
  })

  test('on the Result step', async ({ page }) => {
    // #392's repro link: a fixed amount judged "No", so the "Close the gap" panel shows.
    await page.goto(
      '/?goalId=luxury&mode=save&saveFlavor=duration&itemPrice=6000&takeHomeMode=takehome&takeHome=1000&rateMode=amount&monthlyAmount=1500&growth=0',
    )
    await page.getByRole('button', { name: 'Result', exact: true }).click()
    await page.getByText('Copy result link').waitFor()

    // The header's "Our sources" pill and the "Close the gap" panel's methodology link.
    await expectNewTabLinksWarn(page, 2)
    await expect(page.getByRole('link', { name: `See how the pay rise is worked out → ${WARNING}`, exact: true })).toHaveCount(1)
    await expect(page.getByRole('link', { name: `Our sources ${WARNING}`, exact: true })).toHaveCount(1)
  })
})
