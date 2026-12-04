import { test, expect } from '@playwright/test'
import { goToPlan, goToResult } from './helpers'

// "Paying monthly" mode with 0% APR gives a clean, deterministic
// contribution = price / term for each scenario below. The result now sits on
// the standard dark tile; the verdict colour lives in the top banner — green
// when affordable, red when not.
const AFFORDABLE_GREEN = 'rgb(46, 213, 115)'
const NOT_AFFORDABLE_RED = 'rgb(255, 92, 92)'

test.describe('affordability verdict tiers', () => {
  test('comfortable case: green banner, "comfortably" copy', async ({ page }) => {
    // £100/mo against a £2,000 take-home (no outgoings) = 5% -> comfortable
    await goToPlan(page, { mode: 'monthly', itemPrice: '1200', takeHome: '2000' })
    await goToResult(page)

    await expect(page.getByText(/Yes — it's within reach/)).toBeVisible()
    await expect(page.getByText(/comfortably/)).toBeVisible()
    await expect(page.getByTestId('verdict-banner')).toHaveCSS('background-color', AFFORDABLE_GREEN)
  })

  test('tight case: still green/affordable, but "tight" copy', async ({ page }) => {
    // £900/mo against a £1,000 take-home = 90% -> tight, but still fits
    await goToPlan(page, { mode: 'monthly', itemPrice: '10800', takeHome: '1000' })
    await goToResult(page)

    await expect(page.getByText(/Yes — it's within reach/)).toBeVisible()
    await expect(page.getByText(/tight/)).toBeVisible()
    await expect(page.getByTestId('verdict-banner')).toHaveCSS('background-color', AFFORDABLE_GREEN)
  })

  test('not-affordable case: red banner, "No" verdict', async ({ page }) => {
    // £1,000/mo against £500 spare cash -> exceeds it
    await goToPlan(page, { mode: 'monthly', itemPrice: '12000', takeHome: '500' })
    await goToResult(page)

    await expect(page.getByText(/No — that's a stretch/)).toBeVisible()
    await expect(page.getByText(/more than your spare cash/)).toBeVisible()
    await expect(page.getByTestId('verdict-banner')).toHaveCSS('background-color', NOT_AFFORDABLE_RED)
  })

  test('a shortfall under 50p is still named as a real gap, not £0 (#335)', async ({ page }) => {
    // The repro link from #335: £6,005 over 12 months is £500.4167/month
    // against £500.20 spare cash. Both figures round to £500, so the verdict
    // used to say "No — that's a stretch." above "£500/month is £0 more than
    // your spare cash".
    await page.goto('/?goalId=holiday&mode=save&saveFlavor=goal&itemPrice=6005&takeHome=500.20&goalMonths=12&growth=0')
    await goToResult(page)

    await expect(page.getByText(/No — that's a stretch/)).toBeVisible()
    await expect(page.getByText('£500/month is £1 more than your spare cash.')).toBeVisible()

    const body = await page.locator('body').innerText()
    expect(body, 'no £0 gap quoted beside a "No"').not.toContain('£0 more')
    expect(body).not.toContain('£0/month you')
  })
})
