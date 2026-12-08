import { test, expect, type Page } from '@playwright/test'
import { goToResult } from './helpers'

// The result's "Close the gap" panel (#443): shown only when a plan is judged
// "No" and more spare cash would change that. It leads with the extra spare
// cash a month, says what that is measured against, and gives two routes:
// free it up from the budget, or earn it as a pay rise.

/** The issue's repro: a £4,500 watch at 100% of £300 spare cash, 4% interest. */
const TUDOR_WATCH =
  '/?goalId=luxury&mode=save&saveFlavor=duration&itemName=Tudor%20Watch&itemPrice=4500&takeHomeMode=takehome&takeHome=3200' +
  '&housing=2150&savingsMonthly=750&rateMode=percent&rate=100&growth=4'

/** #392's repro: £1,500/month towards £6,000 on £1,000 take-home, £500 more than spare cash. */
const FIXED_AMOUNT_NO =
  '/?goalId=luxury&mode=save&saveFlavor=duration&itemPrice=6000&takeHomeMode=takehome&takeHome=1000&rateMode=amount&monthlyAmount=1500&growth=0'

/** £6,000 at 50% of £60 spare cash: it needs £200 spare cash to finish within 5 years. */
const SLOW_SHARE =
  '/?goalId=holiday&mode=save&saveFlavor=duration&itemPrice=6000&takeHomeMode=takehome&takeHome=2000&housing=1940&rateMode=percent&rate=50&growth=0'

const panel = (page: Page) => page.getByRole('region', { name: 'Close the gap', exact: true })

async function openResult(page: Page, url: string) {
  await page.goto(url)
  await goToResult(page)
}

test.describe('the "Close the gap" panel', () => {
  test('the Tudor Watch repro shows no panel, and its verdict and headline are unchanged', async ({ page }) => {
    await openResult(page, TUDOR_WATCH)

    await expect(page.getByTestId('verdict-banner')).toContainText("Yes — it's within reach.")
    await expect(page.getByText(/^15 months — /)).toBeVisible()
    await expect(panel(page)).toHaveCount(0)
    await expect(page.getByText(/what salary would this take|YOU CAN COVER IT|already earn enough/i)).toHaveCount(0)
  })

  test('a fixed amount judged "No" leads with the gap the verdict names, and gives both routes', async ({ page }) => {
    await openResult(page, FIXED_AMOUNT_NO)

    await expect(page.getByTestId('verdict-banner')).toContainText('£1,500/month is £500 more than your spare cash.')
    await expect(panel(page).getByTestId('close-the-gap-headline')).toHaveText('£500/month more spare cash would do it.')
    await expect(panel(page)).toContainText("That's the extra it takes to cover the £1,500/month your plan needs.")
    await expect(panel(page).getByTestId('close-the-gap-free')).toContainText(
      "You haven't entered any outgoings or regular saving to cut back on",
    )
    await expect(panel(page).getByTestId('close-the-gap-earn')).toContainText(/Roughly £[\d,]+\/yr more salary/)
    await expect(panel(page)).toContainText(/2026\/27/)
  })

  test('a share-of-spare-cash plan says it is measured against reaching the goal within 5 years', async ({ page }) => {
    await openResult(page, SLOW_SHARE)

    await expect(panel(page).getByTestId('close-the-gap-headline')).toHaveText('£140/month more spare cash would do it.')
    await expect(panel(page)).toContainText('within 5 years, saving 50% of your spare cash')
    await expect(panel(page).getByTestId('close-the-gap-free')).toContainText('Your outgoings come to £1,940 a month.')
  })

  test('in salary mode the pay rise is on the salary typed, not an estimate of it', async ({ page }) => {
    await openResult(page, '/?goalId=big&mode=save&saveFlavor=goal&itemPrice=50000&takeHomeMode=salary&grossSalary=45250&goalMonths=12')

    await expect(panel(page).getByTestId('close-the-gap-earn')).toContainText(
      /^Or earn itAbout £[\d,]+\/yr more salary .* on your £45,250 salary\.$/,
    )
  })
})

for (const width of [320, 360]) {
  test.describe(`the "Close the gap" panel at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    for (const [label, url] of [
      ['a fixed amount', FIXED_AMOUNT_NO],
      ['a share of spare cash', SLOW_SHARE],
    ] as const) {
      test(`fits the card without overflowing, for ${label}`, async ({ page }) => {
        await openResult(page, url)
        const region = panel(page)
        await expect(region).toBeVisible()

        const m = await region.evaluate((el) => {
          const box = el.getBoundingClientRect()
          const overflowing = [el, ...el.querySelectorAll('*')].filter((node) => {
            const r = node.getBoundingClientRect()
            // A visually-hidden screen-reader note (TextLink's "opens in a new
            // tab") is a clipped 1px box its text overflows by design.
            if (r.width <= 1 && r.height <= 1) return false
            return node.scrollWidth > node.clientWidth + 0.5 || r.right > box.right + 0.5 || r.left < box.left - 0.5
          })
          return {
            overflowing: overflowing.map((node) => `${node.tagName} ${node.textContent?.slice(0, 40) ?? ''}`),
            right: box.right,
            viewport: document.documentElement.clientWidth,
            pageScrollWidth: document.documentElement.scrollWidth,
          }
        })
        expect(m.overflowing, 'nothing in the panel overflows it').toEqual([])
        expect(m.right, 'the panel ends inside the viewport').toBeLessThanOrEqual(m.viewport)
        expect(m.pageScrollWidth, 'no sideways scroll').toBeLessThanOrEqual(m.viewport)
      })
    }
  })
}
