import { test, expect, type Page } from '@playwright/test'

/**
 * Lands on the vehicle Details step with the car named and priced. Uses the
 * carousel dot first so the auto-rotate can't move focus mid-test.
 */
async function startVehicle(page: Page, { price = '22000', deposit = '' }: { price?: string; deposit?: string } = {}) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Go to Vehicle' }).click()
  await page.getByRole('button', { name: 'Get started with Vehicle', exact: true }).click()

  await page.getByPlaceholder('e.g. Volkswagen Golf').fill('VW Golf')
  await page.locator('input[type="number"]').nth(0).fill(price)
  if (deposit) await page.getByLabel('Deposit / part-exchange').fill(deposit)
}

/**
 * The Road tax (VED) field. It carries a "?" hint, so #201 moved its label
 * text into a `<span>` inside the `<label>` to keep the hint out of the
 * input's accessible name — which is why this one is worth naming: it is the
 * field most likely to break a label-based query, and `getByLabel` resolves
 * it through the `htmlFor`/`id` link rather than the markup shape.
 */
const vedInput = (page: Page) => page.getByLabel('Road tax (VED) / year', { exact: true })

/** Fills the Budget step's take-home field and jumps to the result via the rail. */
async function budgetAndResult(page: Page, takeHome = '2000') {
  await page.getByLabel('Take-home pay / month').fill(takeHome)
  await page.getByRole('button', { name: 'Result', exact: true }).click()
  await page.getByText('Copy result link').waitFor()
}

test.describe('vehicle flow', () => {
  test('the car gets its own six-step flow on the progress rail', async ({ page }) => {
    await startVehicle(page)
    // Awaited together rather than in sequence: these are read-only
    // assertions against an already-settled page, so nothing here depends on
    // the previous one having finished.
    await Promise.all(
      ['Goal', 'Details', 'Paying for it', 'Running costs', 'Budget', 'Result'].map((label) =>
        expect(page.getByRole('button', { name: label, exact: true })).toBeVisible(),
      ),
    )
    // The generic Plan step is replaced by the two vehicle steps.
    await expect(page.getByRole('button', { name: 'Plan', exact: true })).toHaveCount(0)
  })

  test('PCP with a quoted balloon: only the gap is repaid monthly, and the deal box shows the keep-the-car total', async ({ page }) => {
    await startVehicle(page, { price: '22000', deposit: '2000' })

    // Paying for it: PCP is the default method; switch the balloon to a quote.
    await expect(page.getByRole('button', { name: /^PCP/ })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('slider', { name: 'Interest rate (APR)' }).press('Home') // 0% for round numbers
    await page.getByRole('button', { name: 'I have a quote' }).click()
    await page.getByLabel('Final payment from your quote').fill('8000')

    // Running costs: leave only the £60/month maintenance default standing.
    await page.getByLabel('Miles you drive / year').fill('0')
    await vedInput(page).fill('0')

    await budgetAndResult(page)

    // £20,000 financed less the £8,000 balloon over 48 months = £250/month,
    // plus £60 maintenance = £310 total.
    await expect(page.getByText("Yes — it's within reach.")).toBeVisible()
    await expect(page.getByRole('heading', { name: '£310/mo' })).toBeVisible()
    await expect(page.getByText('PCP PAYMENT')).toBeVisible()
    await expect(page.getByText('£250', { exact: true })).toBeVisible()
    await expect(page.getByText('FINAL PAYMENT', { exact: true })).toBeVisible()
    await expect(page.getByText('£8,000', { exact: true })).toBeVisible()
    await expect(page.getByText('TOTAL IF YOU KEEP IT').locator('xpath=following-sibling::span')).toHaveText('£22,000')

    // The car's deposit was captured in Details, so Budget never asks twice.
    await expect(page.getByText('Already saved towards this')).toHaveCount(0)
  })

  test('PCP with an estimated balloon: the preview, deal box and caveat all carry the depreciation estimate', async ({ page }) => {
    await startVehicle(page, { price: '20000' })

    // Paying for it: the default "Estimate it for me" branch, brand new at
    // average mileage, 0% APR. 48-month term -> £7,443 via the generic curve.
    await page.getByRole('slider', { name: 'Interest rate (APR)' }).press('Home')
    await page.getByRole('slider', { name: 'How old is the car now?' }).press('Home')
    await expect(page.getByText(/plan around a £7,443 final payment/)).toBeVisible()

    await budgetAndResult(page, '3000')

    await expect(page.getByText('FINAL PAYMENT (EST.)')).toBeVisible()
    // Scoped to the result panel — the purchase step's preview shows it too.
    await expect(page.getByTestId('result-panel').getByText('£7,443', { exact: true })).toBeVisible()
    // The default 8,000 miles at 40mpg and 140p/litre ≈ £106/month on fuel.
    await expect(page.getByText('FUEL', { exact: true })).toBeVisible()
    await expect(page.getByText('£106', { exact: true })).toBeVisible()
    // The output warns the balloon is a generic-curve estimate, not a quote.
    const resultPanel = page.getByTestId('result-panel')
    await expect(resultPanel.getByText(/generic depreciation curve/)).toBeVisible()
    await expect(resultPanel.getByText(/GMFV/)).toBeVisible()
  })

  test('cash: no monthly finance cost, the upfront figure is called out, and the cushion caveat shows', async ({ page }) => {
    await startVehicle(page, { price: '10000', deposit: '2000' })

    await page.getByRole('button', { name: /^Cash/ }).click()
    await expect(page.getByText(/£8,000.*on the day/)).toBeVisible()

    // Running costs: zero everything but the £60/month maintenance default.
    await page.getByLabel('Miles you drive / year').fill('0')
    await vedInput(page).fill('0')

    await budgetAndResult(page)

    await expect(page.getByRole('heading', { name: '£60/mo' })).toBeVisible()
    await expect(page.getByText('DUE UPFRONT').locator('xpath=following-sibling::span')).toHaveText('£8,000')
    await expect(page.getByText(/emergency cushion/)).toBeVisible()
    await expect(page.getByText('PCP PAYMENT')).toHaveCount(0)
  })

  test('a cash car the deposit covers outright names no £0 payment (#353)', async ({ page }) => {
    // The repro from #353, through the UI: a part-exchange worth more than the
    // car. `deposit` is capped at the price, so there is nothing left upfront —
    // which used to read "£0 upfront after your £10,000 deposit" and "Paying £0
    // upfront is the cheapest way to buy".
    await startVehicle(page, { price: '10000', deposit: '15000' })
    await page.getByRole('button', { name: /^Cash/ }).click()

    // The purchase step's own inline line.
    await expect(page.getByText(/deposit \/ part-exchange covers the whole price/)).toBeVisible()
    await expect(page.getByText(/That's .* on the day/)).toHaveCount(0)

    await page.getByRole('button', { name: 'Running costs', exact: true }).click()
    await page.getByLabel('Miles you drive / year').fill('0')
    await vedInput(page).fill('0')

    await budgetAndResult(page, '2500')

    const body = await page.locator('body').innerText()
    expect(body, 'no £0 upfront on the page').not.toContain('£0 upfront')
    expect(body, 'no "Paying £0" note').not.toContain('Paying £0')
    // Said the other way round, and the cushion warning kept.
    await expect(page.getByText(/covers the whole price, so there's nothing left to pay upfront/)).toBeVisible()
    await expect(page.getByText(/Your savings cover the car outright/)).toBeVisible()
    await expect(page.getByText(/emergency cushion/)).toBeVisible()
    // The running costs are still quoted and still drive the verdict.
    await expect(page.getByRole('heading', { name: '£60/mo' })).toBeVisible()
  })

  test('a cash car with 40p left to pay shows the 40p, not £0 (#373)', async ({ page }) => {
    // The repro link from #373: the deposit leaves 40p to pay, which whole-pound
    // rounding printed as "£0 upfront" beside a deposit rounded up to £10,000.
    await page.goto('/?goalId=car&vehicleMethod=cash&itemPrice=10000&savings=9999.60&takeHome=2500')
    await page.getByRole('button', { name: 'Result', exact: true }).click()
    await page.getByText('Copy result link').waitFor()

    await expect(page.getByText(/^That's £0\.40 on the day after your £9,999\.60 deposit \/ part-exchange/)).toBeAttached()
    await expect(page.getByText(/^£0\.40 upfront after your £9,999\.60 deposit \/ part-exchange, then/)).toBeVisible()
    await expect(page.getByText('DUE UPFRONT').locator('xpath=following-sibling::span')).toHaveText('£0.40')
    await expect(page.getByText('Paying £0.40 upfront is the cheapest way to buy', { exact: false })).toBeVisible()
    const body = await page.locator('body').innerText()
    expect(body, 'no £0 upfront on the page').not.toContain('£0 upfront')
    expect(body, 'nothing says the deposit covers it').not.toContain('covers the whole price')
  })

  test('car finance the deposit covers names no £0 payment and shows no agreement (#350)', async ({ page }) => {
    // A part-exchange worth more than the car, on hire purchase: nothing is
    // borrowed, which used to read "£0/month on hire purchase over 36 months".
    await startVehicle(page, { price: '10000', deposit: '15000' })
    await page.getByRole('button', { name: /^Hire purchase/ }).click()

    await page.getByRole('button', { name: 'Running costs', exact: true }).click()
    await page.getByLabel('Miles you drive / year').fill('0')
    await vedInput(page).fill('0')

    await budgetAndResult(page, '2500')

    await expect(
      page.getByText(/^Your £10,000 deposit \/ part-exchange covers the whole price, so there's nothing to finance\./),
    ).toBeVisible()
    await expect(page.getByText('DUE UPFRONT').locator('xpath=following-sibling::span')).toHaveText('£0')
    await expect(page.getByText('HIRE PURCHASE PAYMENT')).toHaveCount(0)
    await expect(page.getByText('AMOUNT FINANCED')).toHaveCount(0)
    // Not a bare "£0/month on": the running-costs step says "≈ £0/month on fuel" with mileage at 0.
    expect(await page.locator('body').innerText(), 'no £0/month payment').not.toContain('£0/month on hire purchase')
    // The running costs are still quoted and still drive the verdict.
    await expect(page.getByRole('heading', { name: '£60/mo' })).toBeVisible()
  })

  /*
   * #376. The car seeded `growth: 9.9`, which is between the APR slider's
   * 0.5% steps, so a shared link snapped it to 10 and the monthly payment
   * moved: £317 became £318 on a £20,000 PCP. Nothing is touched here but
   * "Copy result link" and a reload, so the link has to reproduce the result
   * it was copied from exactly.
   */
  test('a copied link reproduces the same headline payment on the car defaults (#376)', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await startVehicle(page, { price: '20000', deposit: '2000' })
    // Straight through on the seeded defaults: PCP, estimated balloon, 48
    // months, and the seeded APR, none of them touched.
    await budgetAndResult(page, '2500')

    const headline = await page.getByRole('heading', { level: 2 }).filter({ hasText: '/mo' }).first().innerText()
    const apr = await page.getByText('APR', { exact: true }).locator('xpath=following-sibling::span').innerText()

    await page.getByRole('button', { name: 'Copy result link' }).click()
    await expect(page.getByRole('status')).toHaveText('Link copied')
    const link = await page.evaluate(() => navigator.clipboard.readText())

    await page.goto(link)
    await page.getByText('Copy result link').waitFor()

    await expect(page.getByRole('heading', { level: 2 }).filter({ hasText: '/mo' }).first()).toHaveText(headline)
    await expect(page.getByText('APR', { exact: true }).locator('xpath=following-sibling::span')).toHaveText(apr)
  })

  test('Budget relabels Transport for the vehicle goal so it reads as additive, not double-counted', async ({ page }) => {
    await startVehicle(page, { price: '22000', deposit: '2000' })
    await page.getByRole('button', { name: 'Running costs', exact: true }).click()
    await page.getByRole('button', { name: 'Budget', exact: true }).click()

    // The car's own fuel/insurance/tax/finance are itemised on earlier steps,
    // so the shared Transport outgoing is relabelled to make clear it's for
    // anything else — not a second place to enter this car's costs.
    await expect(page.getByText('Transport (other than this car)')).toBeVisible()
    await expect(page.getByText('Transport', { exact: true })).toHaveCount(0)
  })

  test('a brand-new car over £40k gets the tax supplement added automatically', async ({ page }) => {
    await startVehicle(page, { price: '45000' })
    await page.getByRole('button', { name: /^Cash/ }).click()

    // Running costs asks the car's age here (cash never asked it earlier).
    await page.getByRole('slider', { name: 'How old is the car?' }).press('Home')
    await expect(page.getByText(/we've added the £440\/year/i)).toBeVisible()

    await budgetAndResult(page, '4000')

    // Matched on the caption's own opening words, not the bare "£440/year
    // supplement" fragment: since #201 that fragment also appears in the VED
    // field's screen-reader-only description, and a clipped 1px element still
    // counts as visible to Playwright, so the loose match resolved to two
    // elements. This names the result caption and nothing else.
    await expect(page.getByText(/Road tax includes the £440\/year supplement/)).toBeVisible()
    // £200 VED + £440 supplement = £640/year ≈ £53/month on the tax row.
    await expect(page.getByText('£53', { exact: true })).toBeVisible()
  })
})
