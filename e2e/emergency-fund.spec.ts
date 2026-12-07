import { test, expect } from '@playwright/test'

// The emergency fund is the one goal with no price: its target is derived from
// cover-months x essential spend, and those essentials are captured in the
// Details step rather than Budget, so the fund has everything it needs before
// the Budget step is reached. This pins that path.
test.describe('emergency fund', () => {
  test('derives a target from essentials in Details and reaches a result without a price', async ({ page }) => {
    await page.goto('/')

    await page.getByRole('button', { name: 'Go to Emergency fund' }).click()
    await page.getByRole('button', { name: 'Get started with Emergency fund', exact: true }).click()

    // No mode toggle for the save-only emergency fund.
    await expect(page.getByRole('button', { name: 'Pay monthly' })).toHaveCount(0)

    // Essentials live here in Details. Housing is the first money field on this
    // step; £1,000 x the default 3 months cover -> a £3,000 target, which sits
    // in MoneyHelper's recommended 3–6 month band.
    const housing = page.locator('input[type="number"]').nth(0)
    await housing.fill('1000')
    await expect(page.getByText(/That's £3,000/)).toBeVisible()
    await expect(page.getByText('Within the recommended 3–6 months.')).toBeVisible()

    // Budget step only needs take-home for the emergency fund. Target it by its
    // label — the Details essentials are earlier number inputs on the page.
    await page.getByRole('button', { name: 'Budget', exact: true }).click()
    const takeHome = page.getByLabel('Take-home pay / month')
    await takeHome.fill('3000')

    await page.getByRole('button', { name: 'Result', exact: true }).click()
    await expect(page.getByText('Copy result link')).toBeVisible()
    await expect(page.getByText(/Emergency fund — £3,000/)).toBeVisible()
    await expect(page.getByText('Time to build your fund')).toBeVisible()
  })

  test('honours the "I have a goal date" plan flavour and reframes the result', async ({ page }) => {
    await page.goto('/')

    await page.getByRole('button', { name: 'Go to Emergency fund' }).click()
    await page.getByRole('button', { name: 'Get started with Emergency fund', exact: true }).click()

    await page.locator('input[type="number"]').nth(0).fill('1000') // housing -> £3,000 target

    await page.getByRole('button', { name: 'Budget', exact: true }).click()
    await page.getByLabel('Take-home pay / month').fill('3000')

    // Plan step: switch from the default duration flavour to a fixed goal date.
    // Before the fix this toggle had no effect on the emergency result.
    await page.getByRole('button', { name: 'Plan', exact: true }).click()
    await page.getByRole('button', { name: 'I have a goal date' }).click()
    await page.getByPlaceholder('MM-YYYY').fill('12-2030')

    await page.getByRole('button', { name: 'Result', exact: true }).click()
    // The result now reframes as the monthly saving needed to hit the cushion by
    // the chosen date, rather than "Time to build your fund".
    await expect(page.getByText('Monthly saving needed')).toBeVisible()
    await expect(page.getByRole('heading', { name: /£[\d,]+\/mo/ })).toBeVisible()
    await expect(page.getByText(/reaches your cushion by December 2030/)).toBeVisible()
  })

  test('a mode=monthly link shows the saving plan, not a finance quote (#342)', async ({ page }) => {
    // The fund has `allowModeToggle: false`, so the UI can never put it in
    // monthly mode — but a link could, and the result quoted a loan repayment
    // (£292/month over 12 months, with APR and interest) under saving copy.
    await page.goto(
      '/?goalId=emergency&takeHome=2500&housing=1000&coverMonths=3&term=12&saveFlavor=duration&rate=25&mode=monthly&growth=30',
    )
    await page.getByRole('button', { name: 'Result', exact: true }).click()
    await page.getByText('Copy result link').waitFor()

    // £1,500 spare cash, 25% of it = £375/month towards the £3,000 cushion.
    await expect(page.getByText('Time to build your fund')).toBeVisible()
    // The figure appears twice — in the subheadline and in the verdict banner
    // below it — which is itself the point: both now read as saving.
    await expect(page.getByText(/Saving £375\/month, you'll have your 3-month cushion \(£3,000\) by then/)).toBeVisible()
    await expect(page.getByTestId('verdict-banner').getByText(/Saving £375\/month/)).toBeVisible()

    const body = await page.locator('body').innerText()
    // None of the finance furniture belongs on this result.
    expect(body, 'no finance quote').not.toContain('£292')
    expect(body, 'no APR row').not.toContain('APR')
    expect(body, 'no interest row').not.toContain('INTEREST')
    expect(body, 'no financed amount').not.toContain('AMOUNT TO FINANCE')
  })

  test('suggests the next month of cover up from what is set aside, not a 1-month cushion (#357)', async ({ page }) => {
    // £3,000 already set aside on £1,000/month essentials is three months of a
    // 12-month fund. 5% of £1,000 spare is £50/month towards the remaining
    // £9,000 — 180 months, so the fund offers a milestone, and it used to be
    // the one month they already had three times over.
    await page.goto('/?goalId=emergency&mode=save&saveFlavor=duration&takeHome=2000&housing=1000&savings=3000&coverMonths=12&rate=5')
    await page.getByRole('button', { name: 'Result', exact: true }).click()
    await page.getByText('Copy result link').waitFor()

    const banner = page.getByTestId('verdict-banner')
    await expect(banner.getByText(/topping up to a 4-month cushion of £4,000 is your next milestone/)).toBeVisible()
    await expect(banner).not.toContainText('1-month cushion')
  })
})
