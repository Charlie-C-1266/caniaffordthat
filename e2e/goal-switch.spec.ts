import { test, expect, type Page } from '@playwright/test'
import { goToResult } from './helpers'

/*
 * #377. Picking the Vehicle and then another goal used to carry the car's APR
 * over as the new goal's "Expected savings interest", because the holiday
 * doesn't seed `growth` and the field kept the car's value. The same holiday
 * then asked for about £364 a month instead of £375.
 */

/** Picks `goal` from the carousel: focus it with its dot, then start with it. */
async function pickGoal(page: Page, goal: string) {
  await page.getByRole('button', { name: `Go to ${goal}` }).click()
  await page.getByRole('button', { name: `Get started with ${goal}`, exact: true }).click()
}

/** Fills in a £3,000 holiday on £2,500 take-home and waits for the plan step. */
async function planHoliday(page: Page) {
  await page.getByPlaceholder('e.g. Two weeks in Italy').fill('Italy')
  const priceInput = page.locator('input[type="number"]').nth(0)
  await priceInput.fill('3000')
  await priceInput.press('Enter')
  const takeHomeInput = page.locator('input[type="number"]').nth(1)
  await takeHomeInput.fill('2500')
  await takeHomeInput.press('Enter')
  await page.getByText(/Scroll for your result/).waitFor()
}

/** The result card's breakdown text, which carries the monthly figure and the goal date. */
async function resultText(page: Page): Promise<string> {
  await goToResult(page)
  return (await page.getByRole('heading', { level: 2 }).filter({ hasText: /£/ }).first().innerText()).trim()
}

test.describe('switching goal (#377)', () => {
  test('Vehicle then Holiday shows 0% savings interest and the same result as a fresh Holiday', async ({ page }) => {
    await page.goto('/')
    await pickGoal(page, 'Holiday')
    await planHoliday(page)
    const savingsInterest = page.getByRole('slider', { name: 'Expected savings interest (optional)' })
    await expect(savingsInterest).toHaveAttribute('aria-valuetext', '0%')
    const fresh = await resultText(page)
    expect(fresh).toContain('£375')

    await page.goto('/')
    await pickGoal(page, 'Vehicle')
    // Back to the carousel by the progress rail, then on to the holiday.
    await page.getByRole('button', { name: 'Goal', exact: true }).click()
    await pickGoal(page, 'Holiday')
    await planHoliday(page)
    await expect(savingsInterest).toHaveAttribute('aria-valuetext', '0%')
    expect(await resultText(page)).toBe(fresh)
  })
})
