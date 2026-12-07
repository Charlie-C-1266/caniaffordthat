import { test, expect } from '@playwright/test'
import { waitForStep } from './helpers'

// #330: a real mouse click always comes after the pointer has moved onto the
// "?", and that hover has already opened the tooltip. Before the fix the click
// then toggled it shut, so clicking a hint to read it made the tooltip flash
// up and vanish. Playwright's click() hovers first, exactly like a person
// does, so it reproduces that sequence in a real browser.
//
// InfoHint's unit tests cover the event sequence in jsdom; this is the
// real-browser half. The emergency fund's Details hint is used because it needs
// no typed input to reach.
const HINT = 'A common rule of thumb is 3–6 months of essential spending set aside.'

test.describe('InfoHint mouse click', () => {
  test('clicking an unopened "?" leaves its tooltip open, and a second click closes it', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Go to Emergency fund' }).click()
    await page.getByRole('button', { name: 'Get started with Emergency fund', exact: true }).click()

    const hint = page.getByRole('button', { name: HINT })
    await expect(hint).toBeVisible()
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    // Let "Get started" scroll the Details step into place and reveal it
    // first, so the "?" isn't still moving under the pointer between the
    // clicks (#438). That scroll waits 260ms before it starts and the tile
    // then slides up 56px; a "?" that moves off a still pointer has rightly
    // been left by it, so the tooltip closed, and the next press landed on
    // whatever had moved under the pointer instead.
    await waitForStep(page, 'Details')

    await hint.click()
    await expect(page.getByRole('tooltip')).toHaveText(HINT)
    await expect(hint).toHaveAttribute('aria-expanded', 'true')

    // The pointer is still resting on the "?": a second click dismisses it
    // without having to move away. Pressed with the raw mouse where it already
    // is, not another hint.click(): that re-runs Playwright's scroll-into-view
    // and pointer move, which on CI could move the pointer off and back on
    // between the clicks, making the second click the start of a new visit.
    await page.mouse.down()
    await page.mouse.up()
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await expect(hint).toHaveAttribute('aria-expanded', 'false')

    // A third click on the same visit reopens it, and moving away still
    // closes a clicked-open tooltip.
    await page.mouse.down()
    await page.mouse.up()
    await expect(page.getByRole('tooltip')).toHaveCount(1)
    await page.mouse.move(5, 5)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
  })
})
