import { test, expect, type Page } from '@playwright/test'
import { PENSION_PERCENT_RANGE } from '../src/lib/sliderRanges'
import { takeHomeBreakdown } from '../src/lib/salary'
import { monthlyPayslipLines } from '../src/lib/payslip'
import { fmtPence, monthYearFromMonths } from '../src/lib/calculations'

// A "Copy result link" URL is user-editable input. MoneyInput refuses a
// negative at the keystroke and on paste, clamping it to "0" so the figure on
// screen can never disagree with the one the maths uses. These tests open
// hand-crafted links to prove hydration holds the same line, rather than
// loading a value the UI itself would have rejected.

/** The price field on the Details step, and the take-home field on Budget — the same ordering helpers.ts relies on. */
function priceInput(page: Page) {
  return page.locator('input[type="number"]').nth(0)
}

function takeHomeInput(page: Page) {
  return page.locator('input[type="number"]').nth(1)
}

/** Opens a shared link and scrolls to the Details step, where the price field lives. */
async function openSharedLink(page: Page, search: string) {
  await page.goto(search)
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await expect(page.getByText("What's the total cost?")).toBeVisible()
}

test.describe('a shared link cannot smuggle in a value the UI would refuse', () => {
  test('a negative price shows as empty, not as -500', async ({ page }) => {
    await openSharedLink(page, '/?goalId=big&itemPrice=-500&takeHome=2500')

    // The headline case from #127: the field used to display -500 while num()
    // fed 0 into every figure on the result screen.
    await expect(priceInput(page)).toHaveValue('')
    // The valid field in the same link is untouched.
    await expect(takeHomeInput(page)).toHaveValue('2500')
  })

  test('non-numeric junk shows as empty rather than being displayed', async ({ page }) => {
    await openSharedLink(page, '/?goalId=big&itemPrice=abc&takeHome=1e999')

    await expect(priceInput(page)).toHaveValue('')
    await expect(takeHomeInput(page)).toHaveValue('')
  })

  test('a valid link still hydrates every field unchanged', async ({ page }) => {
    // The guard against over-zealous sanitising: this must keep working.
    await openSharedLink(page, '/?goalId=big&itemName=New+sofa&itemPrice=1200.50&takeHome=2500&housing=800')

    await expect(priceInput(page)).toHaveValue('1200.50')
    await expect(takeHomeInput(page)).toHaveValue('2500')
    await expect(page.getByPlaceholder('e.g. Wedding, new kitchen, sofa')).toHaveValue('New sofa')
  })

  test('an over-long goal title is capped rather than stretching the layout', async ({ page }) => {
    const long = 'x'.repeat(400)
    await openSharedLink(page, `/?goalId=big&itemName=${long}&itemPrice=1200&takeHome=2500`)

    const name = page.getByPlaceholder('e.g. Wedding, new kitchen, sofa')
    const value = await name.inputValue()
    expect(value.length).toBeLessThanOrEqual(60)
    expect(value.length).toBeGreaterThan(0)

    // And the capped title doesn't force the page sideways on a phone.
    await page.setViewportSize({ width: 375, height: 812 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test('the goal-title field will not accept more than the cap by typing either', async ({ page }) => {
    await openSharedLink(page, '/?goalId=big&itemPrice=1200&takeHome=2500')

    const name = page.getByPlaceholder('e.g. Wedding, new kitchen, sofa')
    await name.fill('z'.repeat(200))
    // maxLength on the input is what keeps the two paths consistent.
    expect((await name.inputValue()).length).toBe(60)
  })
})

// #319: clamping held every shared number inside its slider's bounds but not
// onto its steps, so a link could carry a value the slider itself refuses. The
// browser pins the thumb to the nearest step, so the control disagreed with
// the label beside it and with the figures in the result — and a fractional
// `term` was quoted as a deal no lender offers.
test.describe("a shared link cannot carry a value between a slider's steps", () => {
  /** The reproduction link from #319: a 0.5-stepped pension and APR, and a whole-month term, all given fractions. */
  const OFF_STEP_LINK =
    '/?goalId=holiday&itemPrice=3000&takeHome=2500&takeHomeMode=takehome&mode=monthly' +
    '&studentPlan=plan2&pensionArrangement=netpay&pensionMode=percent' +
    '&pensionPercent=5.1234567&term=13.37&growth=3.14159'

  /** The three sliders the link targets, with the on-step value each has to land on. */
  const SNAPPED = [
    { name: 'Your contribution', value: '5', readOut: '5% of salary' },
    { name: 'Term length', value: '13', readOut: '13 months' },
    { name: 'Interest rate (APR)', value: '3', readOut: '3%' },
  ] as const

  for (const { name, value, readOut } of SNAPPED) {
    test(`the "${name}" slider, its read-out and its thumb all agree`, async ({ page }) => {
      await page.goto(OFF_STEP_LINK)

      const slider = page.getByRole('slider', { name })
      // The thumb's own value, which the browser already snapped to the step...
      await expect(slider).toHaveValue(value)
      // ...now matches the read-out beside it, which is what used to drift.
      await expect(slider).toHaveAttribute('aria-valuetext', readOut)
      await expect(page.getByText(readOut, { exact: true }).first()).toBeVisible()

      // Stated as the general rule too, so this keeps holding if the wording
      // changes: the number in the read-out is the number the slider holds.
      const thumb = await slider.inputValue()
      const text = await slider.getAttribute('aria-valuetext')
      expect(text?.replace(/[^\d.]/g, '')).toBe(thumb)
    })
  }

  test('no off-step figure reaches the result', async ({ page }) => {
    await page.goto(OFF_STEP_LINK)
    await page.getByRole('button', { name: 'Result', exact: true }).click()
    await page.getByText('Copy result link').waitFor()

    const body = await page.locator('body').innerText()
    // The fractions from the link, which used to be quoted back in the
    // repayment line and the pension caption.
    for (const fraction of ['5.1234567', '13.37', '3.14159']) expect(body).not.toContain(fraction)
    // And nothing else fractional crept in where a whole month belongs.
    expect(body).not.toMatch(/\d+\.\d+ months/)
    expect(body).toContain('13 months')
  })

  test('an on-step link is still honoured exactly as written', async ({ page }) => {
    // The guard against over-zealous snapping: 5.5%, 14 months and 3.5% are
    // all values the sliders can produce, so they must survive untouched.
    await page.goto(
      '/?goalId=holiday&itemPrice=3000&takeHome=2500&takeHomeMode=takehome&mode=monthly' +
        '&pensionArrangement=netpay&pensionMode=percent&pensionPercent=5.5&term=14&growth=3.5',
    )

    await expect(page.getByRole('slider', { name: 'Your contribution' })).toHaveValue('5.5')
    await expect(page.getByRole('slider', { name: 'Term length' })).toHaveValue('14')
    await expect(page.getByRole('slider', { name: 'Interest rate (APR)' })).toHaveValue('3.5')
  })
})

/**
 * Every text element inside the result panel that sticks out past the
 * viewport's right edge (#354). Scoped to `result-panel` on purpose: the goal
 * carousel parks its off-screen cards past that edge by design, so a
 * whole-page sweep would flag them.
 */
async function overflowingResultText(page: Page) {
  const width = page.viewportSize()!.width
  return page
    .getByTestId('result-panel')
    .locator('*')
    .evaluateAll(
      (nodes, limit) =>
        nodes
          .filter((node) => node.textContent?.trim())
          .map((node) => ({ right: Math.round(node.getBoundingClientRect().right), text: node.textContent!.trim().slice(0, 40) }))
          .filter((box) => box.right > limit + 1),
      width,
    )
}

// #354: money fields had no upper bound, so `?itemPrice=1e308` wrote 300-digit
// figures that ran ~2,800px off the result card on a phone. The page doesn't
// scroll sideways, so they were simply cut off mid-number.
test.describe('a shared link cannot carry a figure too large for the card', () => {
  test.use({ viewport: { width: 375, height: 800 } })

  test('the repro link shows an empty price, not a 300-digit one', async ({ page }) => {
    // 1e308 is now refused, so the price falls back to its blank default —
    // exactly as `1e999` already did. With no price there is no result to
    // reach, which is the existing behaviour for every rejected figure.
    await page.goto('/?goalId=holiday&mode=save&saveFlavor=duration&itemPrice=1e308&takeHome=2500&rate=50')
    await page.getByRole('button', { name: 'Details', exact: true }).click()

    await expect(priceInput(page)).toHaveValue('')
    await expect(takeHomeInput(page)).toHaveValue('2500')

    const body = await page.locator('body').innerText()
    expect(body, 'no duodecillion figure anywhere').not.toMatch(/[\d,]{20,}/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  })

  test('a figure at the cap is honoured and still fits the result card', async ({ page }) => {
    // The guard against an over-tight bound, and the real test of the layout:
    // £1bn is the largest figure the inputs now hold, so it must round-trip
    // and the result card has to cope with it end to end.
    await page.goto('/?goalId=holiday&mode=save&saveFlavor=duration&itemPrice=1000000000&takeHome=2500&rate=50')
    await page.getByRole('button', { name: 'Details', exact: true }).click()
    await expect(priceInput(page)).toHaveValue('1000000000')

    await page.getByRole('button', { name: 'Result', exact: true }).click()
    await page.getByText('Copy result link').waitFor()

    await expect(page.getByText(/£1,000,000,000/).first()).toBeVisible()
    const overflowing = await overflowingResultText(page)
    expect(overflowing, `result text past the right edge: ${JSON.stringify(overflowing)}`).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  })
})

// #337: `Number('')` is 0, not NaN, so a blank numeric param used to be read
// as a real zero and clamped *up* to the slider's minimum — a truncated link
// quietly became a 1-month cushion, a 1% saving rate or a 1-month term. The
// enum and money params already fall back to the default; these now do too.
test.describe('a blank numeric param falls back to the default, not the slider floor', () => {
  test('the repro link from #337 leaves the cover slider on the default 3 months', async ({ page }) => {
    await page.goto('/?goalId=emergency&coverMonths=&takeHome=2000')

    const slider = page.getByRole('slider', { name: 'Months of cover' })
    await expect(slider).toHaveValue('3')
    await expect(slider).toHaveAttribute('aria-valuetext', '3 months')
    await expect(page.getByText('3 months', { exact: true }).first()).toBeVisible()
    // The floor the bug landed on, so a regression is caught by name.
    await expect(slider).not.toHaveValue('1')
  })

  test('a blank term and APR leave the finance sliders on their defaults', async ({ page }) => {
    await page.goto('/?goalId=holiday&itemPrice=3000&takeHome=2500&mode=monthly&term=&growth=')

    await expect(page.getByRole('slider', { name: 'Term length' })).toHaveValue('12')
    await expect(page.getByRole('slider', { name: 'Interest rate (APR)' })).toHaveValue('0')
  })
})

// #336: `goalMonths` had a floor but no ceiling, on the belief that the
// goal-date field accepts any future date. It doesn't — MonthYearInput takes a
// 7-character MM-YYYY — so a link with a huge figure made the result read
// "To have £1,000 by Invalid Date" above a £0/mo headline.
test.describe('a shared link cannot carry a goal date the field could never show', () => {
  /** The reproduction link from #336. */
  const HUGE_GOAL_MONTHS = '/?goalId=holiday&mode=save&saveFlavor=goal&itemPrice=1000&takeHome=2000&goalMonths=1e7'

  test('leaves no "Invalid Date" or NaN anywhere, and shows a real month and year', async ({ page }) => {
    await page.goto(HUGE_GOAL_MONTHS)

    // The goal-date field itself, where the figure is displayed.
    const goalDateInput = page.getByPlaceholder('MM-YYYY')
    await expect(goalDateInput).toHaveValue(/^(0[1-9]|1[0-2])-\d{4}$/)
    await expect(goalDateInput).toHaveValue('12-9999')

    await page.getByRole('button', { name: 'Result', exact: true }).click()
    await page.getByText('Copy result link').waitFor()

    const body = await page.locator('body').innerText()
    expect(body, 'no Invalid Date on the page').not.toContain('Invalid Date')
    expect(body, 'no NaN on the page').not.toContain('NaN')
    expect(body).toContain('December 9999')
  })

  test('an in-range goal date is still honoured exactly as written', async ({ page }) => {
    // The guard against over-zealous clamping: 36 months is a date the field
    // can show, so it must survive untouched.
    await page.goto('/?goalId=holiday&mode=save&saveFlavor=goal&itemPrice=1000&takeHome=2000&goalMonths=36')
    await expect(page.getByPlaceholder('MM-YYYY')).toHaveValue(monthYearFromMonths(36))
  })
})

// #296: #127 proved hydration never shows a value the UI couldn't produce, but
// only for the older fields. The pay-profile fields #291 added each have
// guards in `urlState.ts` that are unit-tested and never run end to end. A
// link naming relief at source is the likeliest of these, since the design doc
// lists it as a deliberate fallback.
//
// Tests only. Every case below was probed against dev first and already
// behaves correctly — nothing here records a bug.

/**
 * Opens a salary-mode link and lands on the Budget step, where "About your
 * pay" lives. No `takeHome` is carried: since #292 hydration works it out
 * from the salary and the sanitised pay profile, so the flow reaches a result
 * without one and a hostile profile can't hide behind a stored figure.
 */
async function openPayLink(page: Page, params: string) {
  await page.goto(`/?goalId=big&mode=save&saveFlavor=goal&itemPrice=1200&takeHomeMode=salary&grossSalary=35000&${params}`)
  await page.getByLabel('Step progress').getByRole('button', { name: 'Budget', exact: true }).click()
  const box = page.getByRole('group', { name: 'Each month' })
  await expect(box.getByText('SALARY', { exact: true })).toBeVisible()
  return box
}

/**
 * The take-home a £35,000 salary reaches with nothing taken but tax and NI
 * (£2,393.30 in 2026/27), worked out the way the payslip's TAKE-HOME row is,
 * so the April tax-year refresh updates it along with the page.
 */
const NO_DEDUCTIONS_TAKE_HOME = fmtPence(monthlyPayslipLines(takeHomeBreakdown(35_000)).takeHome / 100)

test.describe('a shared link cannot smuggle in a pay profile the UI would refuse', () => {
  test('relief at source falls back to no pension, leaving take-home untouched', async ({ page }) => {
    // The one arrangement the site deliberately does not offer yet.
    const box = await openPayLink(page, 'pensionArrangement=ras&pensionMode=percent&pensionPercent=5')

    await expect(box.getByText('PENSION', { exact: true })).toHaveCount(0)
    await expect(box.getByText(NO_DEDUCTIONS_TAKE_HOME)).toBeVisible()
    await expect(page.getByText(/no student loan or pension/).first()).toBeVisible()

    // It must not be offered as a choice either, and it must not force the
    // section open by itself.
    await expect(page.getByRole('group', { name: 'Workplace pension' }).getByRole('button', { name: 'Relief at source' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^About your pay/ })).toHaveAttribute('aria-expanded', 'false')
  })

  for (const [name, params] of [
    ['an unknown pension arrangement', 'pensionArrangement=bogus'],
    ['an unknown student loan plan', 'studentPlan=plan9'],
    ['a non-boolean postgraduate loan', 'postgradLoan=yes'],
  ] as const) {
    test(`ignores ${name}`, async ({ page }) => {
      const box = await openPayLink(page, params)

      await expect(box.getByText(NO_DEDUCTIONS_TAKE_HOME)).toBeVisible()
      await expect(page.getByText(/no student loan or pension/).first()).toBeVisible()
    })
  }

  for (const [name, percent, expected] of [
    ['above the range', '999', PENSION_PERCENT_RANGE.max],
    ['below the range', '-5', PENSION_PERCENT_RANGE.min],
  ] as const) {
    test(`clamps a pension percentage ${name} into the slider's own bounds`, async ({ page }) => {
      await openPayLink(page, `pensionArrangement=netpay&pensionMode=percent&pensionPercent=${percent}`)

      // The slider shows the clamped value, and so does the caption beside it.
      await expect(page.getByRole('slider', { name: 'Your contribution' })).toHaveValue(String(expected))
      await expect(page.getByText(`${expected}% of salary`).first()).toBeVisible()
      await expect(page.getByText(new RegExp(`${expected}% net pay pension`)).first()).toBeVisible()
    })
  }

  for (const [name, amount] of [
    ['a negative amount', '-100'],
    ['non-numeric junk', 'abc'],
  ] as const) {
    test(`rejects ${name} for the monthly pension, as the other money fields are held`, async ({ page }) => {
      const box = await openPayLink(page, `pensionArrangement=netpay&pensionMode=amount&pensionMonthlyAmount=${amount}`)

      // Sanitised to the default, so nothing is taken — exactly what an empty
      // amount means.
      await expect(box.getByText('PENSION', { exact: true })).toHaveCount(0)
      await expect(box.getByText(NO_DEDUCTIONS_TAKE_HOME)).toBeVisible()
      await expect(page.getByLabel('Your contribution')).toHaveValue('')
    })
  }

  for (const [name, params] of [
    ['relief at source', 'pensionArrangement=ras&pensionMode=percent&pensionPercent=5'],
    ['an unknown arrangement', 'pensionArrangement=bogus'],
    ['an unknown plan', 'studentPlan=plan9'],
    ['a non-boolean loan flag', 'postgradLoan=yes'],
    ['an out-of-range percentage', 'pensionArrangement=netpay&pensionMode=percent&pensionPercent=999'],
    ['a negative percentage', 'pensionArrangement=netpay&pensionMode=percent&pensionPercent=-5'],
    ['a negative amount', 'pensionArrangement=netpay&pensionMode=amount&pensionMonthlyAmount=-100'],
    ['junk for an amount', 'pensionArrangement=netpay&pensionMode=amount&pensionMonthlyAmount=abc'],
    ['an unknown pension mode', 'pensionArrangement=netpay&pensionMode=sideways&pensionPercent=5'],
  ] as const) {
    test(`leaves no NaN, no negative figure and no console error for ${name}`, async ({ page }) => {
      const errors: string[] = []
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text())
      })
      page.on('pageerror', (error) => errors.push(String(error)))

      await openPayLink(page, params)
      const budgetText = await page.locator('body').innerText()
      expect(budgetText, 'the Budget step shows no NaN').not.toContain('NaN')
      // The payslip's deductions use a true minus sign (U+2212) joined to the
      // figure, so a hyphen-minus before a £ would be a real negative.
      expect(budgetText, 'the Budget step shows no negative money figure').not.toMatch(/-£/)

      // On to the result, where the same figures are spent.
      await page.getByLabel('Step progress').getByRole('button', { name: 'Result', exact: true }).click()
      await page.getByText('Copy result link').waitFor()
      const resultText = await page.locator('body').innerText()
      expect(resultText, 'the result shows no NaN').not.toContain('NaN')
      expect(resultText, 'the result shows no negative money figure').not.toMatch(/-£/)

      expect(errors, `console errors: ${errors.join(' | ')}`).toEqual([])
    })
  }
})

// #384: the goal month a link now carries, `goalDate`, is held to the same
// line as the legacy `goalMonths`: what the goal-date field could show.
test.describe('a shared goalDate is held to what the goal-date field can show (#384)', () => {
  const HOLIDAY = '/?goalId=holiday&mode=save&saveFlavor=goal&itemPrice=1000&takeHome=2000'

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-03-15T12:00:00'))
  })

  test('a goal month already past is moved to next month', async ({ page }) => {
    await page.goto(`${HOLIDAY}&goalDate=2027-01`)
    await expect(page.getByPlaceholder('MM-YYYY')).toHaveValue('04-2027')
  })

  test('December 9999 is accepted as written', async ({ page }) => {
    await page.goto(`${HOLIDAY}&goalDate=9999-12`)
    await expect(page.getByPlaceholder('MM-YYYY')).toHaveValue('12-9999')
  })

  test('a malformed goalDate falls back to the default twelve months', async ({ page }) => {
    await page.goto(`${HOLIDAY}&goalDate=2027-13`)
    await expect(page.getByPlaceholder('MM-YYYY')).toHaveValue('03-2028')
  })

  test('goalDate wins over a legacy goalMonths in the same link', async ({ page }) => {
    await page.goto(`${HOLIDAY}&goalMonths=20&goalDate=2027-08`)
    await expect(page.getByPlaceholder('MM-YYYY')).toHaveValue('08-2027')
  })
})
