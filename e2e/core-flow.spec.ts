import { test, expect } from '@playwright/test'
import { goToPlan, goToResult } from './helpers'

test.describe('core flow', () => {
  test('landing is the goal carousel with its value-prop pill', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'What are you saving for?' })).toBeVisible()
    await expect(page.getByText('Free · no sign-up · takes 2 minutes')).toBeVisible()
    // The carousel opens focused on the first selectable goal — Vehicle, now
    // its calculator is live.
    await expect(page.getByRole('button', { name: 'Get started with Vehicle', exact: true })).toBeVisible()
  })

  test('before a goal is chosen, only the carousel + placeholder exist — no budget/plan/result', async ({ page }) => {
    await page.goto('/')

    // The Step 1 placeholder is present as a nudge back to the carousel...
    await expect(page.getByText('Scroll back up and pick a goal to get started')).toBeVisible()
    // ...but the later steps aren't rendered, so they can't be scrolled into.
    await expect(page.getByText("What's coming in")).toHaveCount(0)
    await expect(page.getByText('Copy result link')).toHaveCount(0)
    // The progress rail is trimmed to the two reachable steps.
    await expect(page.getByRole('button', { name: 'Budget', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Result', exact: true })).toHaveCount(0)
  })

  test('goal picker shows goals, and choosing one advances to tailored details', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'What are you saving for?' })).toBeVisible()

    await page.getByRole('button', { name: 'Go to Big purchase' }).click()
    await page.getByRole('button', { name: 'Get started with Big purchase', exact: true }).click()

    await expect(page.getByPlaceholder('e.g. Wedding, new kitchen, sofa')).toBeVisible()
  })

  test('the "Get started" CTA can be activated from the keyboard', async ({ page }) => {
    // The CTA is a plain <button>, so Enter and Space are the browser's own
    // activation. Its unit tests pin that it stays one; this presses the keys
    // for real, which jsdom can't do.
    await page.goto('/')
    await page.getByRole('button', { name: 'Go to Big purchase' }).click()

    const cta = page.getByRole('button', { name: 'Get started with Big purchase', exact: true })
    await cta.focus()
    await expect(cta).toBeFocused()
    await cta.press('Enter')
    await expect(page.getByPlaceholder('e.g. Wedding, new kitchen, sofa')).toBeVisible()
  })

  test('Space activates the "Get started" CTA too', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Go to Holiday' }).click()

    const cta = page.getByRole('button', { name: 'Get started with Holiday', exact: true })
    await cta.focus()
    await cta.press(' ')
    await expect(page.getByPlaceholder('e.g. Two weeks in Italy')).toBeVisible()
  })

  test('Mortgage is shown as coming soon and cannot be chosen', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Go to Mortgage' }).click()
    await expect(page.getByRole('button', { name: 'Coming soon', exact: true })).toBeDisabled()
  })

  test('the carousel wraps: going back from the first goal lands on the last', async ({ page }) => {
    await page.goto('/')
    // Focus the first card, Vehicle (clicking also stops the auto-rotate).
    await page.getByRole('button', { name: 'Go to Vehicle' }).click()
    await expect(page.getByRole('button', { name: 'Get started with Vehicle', exact: true })).toBeVisible()

    // Left from the first goal wraps to the last, Mortgage.
    await page.getByRole('button', { name: 'Previous goal' }).click()
    await expect(page.getByRole('button', { name: 'Mortgage (coming soon)' })).toBeVisible()

    // Right from the last wraps back to the first.
    await page.getByRole('button', { name: 'Next goal' }).click()
    await expect(page.getByRole('button', { name: 'Get started with Vehicle', exact: true })).toBeVisible()
  })

  test('entering a price and pressing Enter advances to the budget step', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Go to Big purchase' }).click()
    await page.getByRole('button', { name: 'Get started with Big purchase', exact: true }).click()

    await page.getByPlaceholder('e.g. Wedding, new kitchen, sofa').fill('New sofa')
    const priceInput = page.locator('input[type="number"]').nth(0)
    await priceInput.fill('1200')
    await priceInput.press('Enter')

    await expect(page.getByText("What's coming in")).toBeVisible()
    await expect(page.getByText('Housing (rent/mortgage)')).toBeVisible()
    // The plain "Transport" label is a vehicle-goal-only relabel — every
    // other goal keeps the generic outgoing field untouched.
    await expect(page.getByText('Transport', { exact: true })).toBeVisible()
  })

  test('budget fields default to £0 and take-home + Enter advances to the plan step', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Go to Big purchase' }).click()
    await page.getByRole('button', { name: 'Get started with Big purchase', exact: true }).click()
    await page.getByPlaceholder('e.g. Wedding, new kitchen, sofa').fill('New sofa')
    const priceInput = page.locator('input[type="number"]').nth(0)
    await priceInput.fill('1200')
    await priceInput.press('Enter')

    const housingInput = page.locator('input[type="number"]').nth(2)
    await expect(housingInput).toHaveValue('0')

    const takeHomeInput = page.locator('input[type="number"]').nth(1)
    await takeHomeInput.fill('2000')
    await takeHomeInput.press('Enter')

    await expect(page.getByText('How do you want')).toBeVisible()
  })

  test('the share-of-spare-cash slider shows the £/month it represents', async ({ page }) => {
    await goToPlan(page, { itemPrice: '1200', takeHome: '2000' })
    // Default 25% of £2,000 spare cash (no outgoings) = £500/mo, shown live.
    await expect(page.getByText('25% · £500/mo')).toBeVisible()

    // Accessibility: the slider is named and announces the formatted value,
    // not just the bare number, to assistive tech.
    const slider = page.getByRole('slider', { name: "Share of spare cash you'll save" })
    await expect(slider).toHaveAttribute('aria-valuetext', '25% · £500/mo')
  })

  test('the duration flow accepts a fixed monthly amount as an alternative to the % slider', async ({ page }) => {
    await goToPlan(page, { itemPrice: '1200', takeHome: '2000' })

    // Swap the % slider for a typed fixed amount, and set £300/month.
    await page.getByRole('button', { name: 'Fixed amount' }).click()
    const amountInput = page.getByLabel('Monthly saving')
    await amountInput.fill('300')

    await goToResult(page)
    // £1,200 target at the typed £300/mo (0% growth) -> 4 months, driven by the
    // fixed amount rather than the 25% rate.
    await expect(page.getByText(/Saving £300\/month, you'll reach £1,200/)).toBeVisible()
  })

  test('full flow reaches a result with the expected verdict and breakdown', async ({ page }) => {
    await goToPlan(page, { itemName: 'New sofa', itemPrice: '1200', takeHome: '2000' })
    // Switch to goal-date flavour (default goalMonths=12, 0% growth) for a
    // deterministic £1,200/12 = £100/mo, rather than duration mode's
    // months-to-save headline, whose expected date shifts with "now".
    await page.getByRole('button', { name: 'I have a goal date' }).click()

    await goToResult(page)

    await expect(page.getByText(/Yes — it's within reach/)).toBeVisible()
    await expect(page.getByRole('heading', { name: '£100/mo' })).toBeVisible()
    await expect(page.getByText(/New sofa — £1,200/)).toBeVisible()

    // The projection chart is labelled: a title and a time x-axis that starts
    // at "now" (the money y-axis and end date are asserted via the breakdown).
    await expect(page.getByText('Savings balance over time')).toBeVisible()
    await expect(page.getByText('Now', { exact: true })).toBeVisible()
  })

  test('savings that already cover the price say so, with no saving plan (#343)', async ({ page }) => {
    // A shared link carries the savings, so the test needn't fill the Budget step.
    await page.goto('/?goalId=big&mode=save&saveFlavor=duration&itemPrice=1000&savings=1500&takeHome=2000')
    await goToResult(page)

    await expect(page.getByRole('heading', { name: 'You can afford it now' })).toBeVisible()
    await expect(page.getByText("You've already saved £1,500 — enough to cover the £1,000 price.")).toBeVisible()
    await expect(page.getByText(/Yes — it's within reach/)).toBeVisible()
    await expect(page.getByText(/Saving £[\d,]+\/month/)).toHaveCount(0)
  })

  test('an over-committed budget says so, instead of "increase how much you save" (#356)', async ({ page }) => {
    // The repro link from #356: £900 take-home against £1,200 housing, so
    // spare cash is £0 and the saving slider is a percentage of nothing.
    await page.goto('/?goalId=big&mode=save&saveFlavor=duration&itemName=Sofa&itemPrice=2500&takeHome=900&housing=1200')
    await goToResult(page)

    await expect(page.getByText(/No — that's a stretch/)).toBeVisible()
    await expect(
      page.getByText(
        "Your outgoings are £300/month more than your take-home pay, so there's nothing left to save from. Trimming them, or a higher take-home, is the first step.",
      ),
    ).toBeVisible()
    // The advice that could not be acted on.
    await expect(page.getByText(/Increase how much you save each month/)).toHaveCount(0)
  })

  test('a fixed monthly saving above spare cash is a No, not a Yes (#349)', async ({ page }) => {
    // Driven through the Plan step's own Fixed amount field, which is where
    // the contradiction was visible: its caption said "That's more than your
    // £2,000 spare cash a month" while the result said "Yes".
    await goToPlan(page, { itemPrice: '500', takeHome: '2000' })

    await page.getByRole('button', { name: 'Fixed amount' }).click()
    await page.getByLabel('Monthly saving').fill('5000')

    // The step's warning, which the result used to disagree with.
    await expect(page.getByText("That's more than your £2,000 spare cash a month.")).toBeVisible()

    await goToResult(page)

    await expect(page.getByText(/No — that's a stretch/)).toBeVisible()
    await expect(page.getByText('£5,000/month is £3,000 more than your spare cash.')).toBeVisible()
    await expect(page.getByText(/Yes — it's within reach/)).toHaveCount(0)
    await expect(page.getByText(/gets you there by/)).toHaveCount(0)
    // The timeline is still shown, so the arithmetic remains visible.
    await expect(page.getByText("Saving £5,000/month, you'll reach £500 by then.")).toBeVisible()
  })

  test('a one-month finance term reads "over 1 month", not "1 months" (#352)', async ({ page }) => {
    // The repro link from #352. The term slider's floor is 1 month, so this is
    // reachable from the UI; a shared link gets there without dragging it.
    await page.goto('/?goalId=big&mode=monthly&itemPrice=1200&takeHome=2500&term=1&growth=0')
    await goToResult(page)

    await expect(page.getByText('Financing £1,200 at 0% APR over 1 month.')).toBeVisible()
    await expect(page.getByText(/over 1 months/)).toHaveCount(0)
  })
})
