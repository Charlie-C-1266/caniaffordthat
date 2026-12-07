import { test, expect, type Page } from '@playwright/test'
import { goToPlan, goToResult } from './helpers'

/*
 * The result card's share action reports its outcome by swapping the button's
 * label, which a screen reader does not notice. These check the polite live
 * region that announces it instead — in a real browser, where the clipboard
 * API and the visually-hidden styles both actually exist.
 */
test.describe('copy result link announcement', () => {
  test('the live region is present and empty before the button is clicked', async ({ page }) => {
    await goToPlan(page)
    await goToResult(page)

    const status = page.getByRole('status')
    await expect(status).toHaveCount(1)
    // Already in the DOM, so the later text change is a change the browser
    // can announce rather than a freshly inserted node.
    await expect(status).toHaveText('')
  })

  test('a successful copy is announced, then the region empties again', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await goToPlan(page)
    await goToResult(page)

    const status = page.getByRole('status')
    await page.getByRole('button', { name: 'Copy result link' }).click()

    await expect(status).toHaveText('Link copied')
    // The visible label still says its own thing — the announcement is a
    // sibling, not part of the button's name.
    await expect(page.getByRole('button', { name: 'Link copied ✓' })).toBeVisible()

    // The 2s label window ends and takes the announcement with it.
    await expect(status).toHaveText('', { timeout: 4000 })
    await expect(page.getByRole('button', { name: 'Copy result link' })).toBeVisible()
  })

  test('a failed copy is announced too — the message most worth hearing', async ({ page }) => {
    await goToPlan(page)
    await goToResult(page)

    // Break both paths the clipboard helper tries: the async API and the
    // legacy execCommand fallback. Without this the copy simply succeeds in
    // Chromium, and the failure branch is unreachable from e2e.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new Error('denied')),
        },
      })
      document.execCommand = () => false
    })

    await page.getByRole('button', { name: 'Copy result link' }).click()

    await expect(page.getByRole('status')).toHaveText("Couldn't copy the link — try again")
    await expect(page.getByRole('button', { name: "Couldn't copy — try again" })).toBeVisible()
  })

  test('the announcement is in the accessibility tree but takes up no visible space', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await goToPlan(page)
    await goToResult(page)

    await page.getByRole('button', { name: 'Copy result link' }).click()
    const status = page.getByRole('status')
    await expect(status).toHaveText('Link copied')

    // Clipped to a 1px box rather than hidden with display/visibility, which
    // would drop it out of the accessibility tree and silence it.
    const box = await status.boundingBox()
    expect(box?.width).toBeLessThanOrEqual(1)
    expect(box?.height).toBeLessThanOrEqual(1)
    const { display, visibility } = await status.evaluate((el) => {
      const s = getComputedStyle(el)
      return { display: s.display, visibility: s.visibility }
    })
    expect(display).not.toBe('none')
    expect(visibility).toBe('visible')

    // And it is reachable by role, which is what an assistive technology
    // walking the tree would find.
    await expect(status).toHaveAttribute('role', 'status')
  })
})

/*
 * #410. The execCommand fallback has to focus a throwaway textarea for the
 * copy, and it used to leave focus on <body> afterwards: the next Tab
 * restarted at the top of the page and reached the header instead of the next
 * result action (WCAG 2.4.3, Focus Order). The fallback runs whenever the
 * async Clipboard API is missing or rejects — plain http, an older browser, or
 * clipboard permission denied — so this drives it through the rejecting path
 * with execCommand left real.
 */
/** Breaks the async Clipboard API so the legacy execCommand path runs. */
const forceFallback = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('denied')) },
    })
  })

test.describe('copy result link keyboard focus (#410)', () => {
  test('keeps focus on the button, so the next Tab reaches "Pick another goal"', async ({ page }) => {
    await goToPlan(page)
    await goToResult(page)
    await forceFallback(page)

    const copy = page.getByRole('button', { name: 'Copy result link' })
    await copy.focus()
    await page.keyboard.press('Enter')

    // The copy went through the fallback, not the (broken) Clipboard API.
    await expect(page.getByRole('status')).toHaveText('Link copied')
    await expect(page.getByRole('button', { name: 'Link copied ✓' })).toBeFocused()

    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Pick another goal' })).toBeFocused()
  })

  test('keeps focus on the button even when the fallback itself fails', async ({ page }) => {
    await goToPlan(page)
    await goToResult(page)
    await forceFallback(page)
    await page.evaluate(() => {
      document.execCommand = () => false
    })

    const copy = page.getByRole('button', { name: 'Copy result link' })
    await copy.focus()
    await page.keyboard.press('Enter')

    await expect(page.getByRole('button', { name: "Couldn't copy — try again" })).toBeFocused()
  })

  test('the Clipboard API path leaves focus where it was too', async ({ page, context }) => {
    // The regression assertion for the path that already worked.
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await goToPlan(page)
    await goToResult(page)

    await page.getByRole('button', { name: 'Copy result link' }).focus()
    await page.keyboard.press('Enter')

    await expect(page.getByRole('button', { name: 'Link copied ✓' })).toBeFocused()
  })
})

/*
 * #384. A link used to carry the goal date as a count of months from the day
 * it was copied, so it slid later by every month before it was opened. It
 * now carries the goal month itself, `goalDate`, which a recipient opening it
 * months later sees unchanged.
 */
test.describe('copy result link keeps the goal date (#384)', () => {
  test('a link copied in December 2026 and opened in March 2027 still aims for August 2027', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.clock.setFixedTime(new Date('2026-12-03T12:00:00'))
    await page.goto('/?goalId=holiday&mode=save&saveFlavor=goal&itemName=Italy&itemPrice=3000&takeHome=2500&goalDate=2027-08')
    await expect(page.getByPlaceholder('MM-YYYY')).toHaveValue('08-2027')
    await page.getByRole('button', { name: 'Result', exact: true }).click()
    await page.getByRole('button', { name: 'Copy result link' }).click()
    // The goal-date field has a status region of its own, so this one is picked out by its text.
    await expect(page.getByRole('status').filter({ hasText: 'Link copied' })).toBeAttached()
    const link = await page.evaluate(() => navigator.clipboard.readText())
    const params = new URL(link).searchParams
    expect(params.get('goalDate')).toBe('2027-08')
    expect(params.has('goalMonths')).toBe(false)

    const later = await context.newPage()
    await later.clock.setFixedTime(new Date('2027-03-15T12:00:00'))
    await later.goto(link)
    await expect(later.getByPlaceholder('MM-YYYY')).toHaveValue('08-2027')
    await later.getByRole('button', { name: 'Result', exact: true }).click()
    await later.getByText('Copy result link').waitFor()
    // Five months left rather than eight, so £600 a month rather than £375.
    await expect(later.getByText('To have £3,000 by August 2027', { exact: false })).toBeVisible()
    await expect(later.getByText('£600', { exact: false }).first()).toBeVisible()
  })
})
