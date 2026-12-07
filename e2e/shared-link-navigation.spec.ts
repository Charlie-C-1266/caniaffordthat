import { test, expect, type Page } from '@playwright/test'

/*
 * #414. On a page opened from a shared result link, the link's query string
 * stayed in the address bar after the user picked a different goal. A reload
 * then threw their new goal away and brought the shared one back.
 */

const SHARED = '/?goalId=big&itemName=Sofa&itemPrice=1500&takeHome=2000'

/** The Details step's price field: the first number input on the page. */
const priceInput = (page: Page) => page.locator('input[type="number"]').nth(0)

test.describe('picking a goal after opening a shared link (#414)', () => {
  test('drops the shared params, so a reload starts clean', async ({ page }) => {
    await page.goto(SHARED)
    await page.getByText('Copy result link').waitFor()

    await page.getByRole('button', { name: 'Pick another goal' }).click()
    await page.getByRole('button', { name: 'Go to Holiday' }).click()
    await page.getByRole('button', { name: 'Get started with Holiday', exact: true }).click()
    await priceInput(page).fill('4000')

    await expect(page).toHaveURL(/\/$/)
    expect(new URL(page.url()).search).toBe('')

    await page.reload()
    // The goal picker with default state, not the shared Big purchase: no
    // goal picked, so the rail offers only the carousel and its placeholder,
    // and there is no price field (with the shared £1,500 or otherwise).
    const rail = page.getByRole('navigation', { name: 'Step progress' })
    await expect(rail.getByRole('button')).toHaveCount(2)
    await expect(page.getByRole('heading', { level: 1, name: 'What are you saving for?' })).toBeVisible()
    await expect(page.getByText(/Step 1 — Something major/i)).toHaveCount(0)
    await expect(page.locator('input[type="number"]')).toHaveCount(0)
  })

  test('drops them when Enter picks the goal from the keyboard', async ({ page }) => {
    await page.goto(SHARED)
    await page.getByText('Copy result link').waitFor()
    await page.getByRole('button', { name: 'Pick another goal' }).click()
    await page.getByRole('button', { name: 'Go to Holiday' }).click()
    await page.getByRole('button', { name: 'Get started with Holiday', exact: true }).press('Enter')

    await expect(page).toHaveURL(/\/$/)
  })

  test('still restores the shared result on a reload when no goal was picked', async ({ page }) => {
    await page.goto(SHARED)
    await page.getByText('Copy result link').waitFor()
    await page.reload()
    await page.getByText('Copy result link').waitFor()
    expect(new URL(page.url()).search).toBe(new URL(SHARED, page.url()).search)
    await expect(priceInput(page)).toHaveValue('1500')
  })
})
