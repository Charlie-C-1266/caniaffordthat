import { test, expect, type Locator, type Page } from '@playwright/test'

// #339: the four "How are you buying it?" chips sat in one row that couldn't
// wrap, and each chip can't shrink below its text. At 320px the row ran 16px
// past the card's edge, into the progress rail's hit targets, and before
// #328 it made the whole page scroll sideways. The row now wraps a pair at a
// time. Chips are found by role and name, not markup (#332).

const METHODS = ['Cash', 'PCP', 'Hire purchase', 'Bank loan'] as const
const PHONE_WIDTHS = [320, 360, 375, 414] as const

/** The vehicle flow's "Paying for it" step, with the car named and priced. */
async function goToPayingForIt(page: Page): Promise<Locator> {
  await page.goto('/?goalId=car&itemName=VW+Golf&itemPrice=22000')
  await page.getByLabel('Step progress').getByRole('button', { name: 'Paying for it', exact: true }).click()
  const heading = page.getByRole('heading', { level: 2, name: 'How are you buying it?' })
  await expect(heading).toBeVisible()
  // The heading sits directly in the step's card.
  return heading.locator('xpath=..')
}

const chip = (card: Locator, name: string) => card.getByRole('button', { name, exact: true })

interface Box {
  top: number
  bottom: number
  left: number
  right: number
}

/**
 * The card's box, the box inside its padding, and each chip's, read in one go
 * so a scroll can't land between them. Chips are held to the content box: at
 * 320px the unwrapped row ended inside the card's padding, 16px past where
 * its content stops, which is what crowded the progress rail.
 */
async function measure(page: Page, card: Locator): Promise<{ card: Box; content: Box; chips: Box[]; pageOverflow: number }> {
  const handles = await Promise.all([card, ...METHODS.map((name) => chip(card, name))].map((locator) => locator.elementHandle()))
  return page.evaluate((elements) => {
    const boxes = elements.map((element) => {
      if (element === null) throw new Error('expected the card and every chip to be rendered')
      const { top, bottom, left, right } = element.getBoundingClientRect()
      return { top, bottom, left, right }
    })
    const [cardBox] = boxes
    const style = getComputedStyle(elements[0] as Element)
    const inset = (side: 'Top' | 'Bottom' | 'Left' | 'Right') =>
      parseFloat(style.getPropertyValue(`padding-${side.toLowerCase()}`)) +
      parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`))
    return {
      card: cardBox,
      content: {
        top: cardBox.top + inset('Top'),
        bottom: cardBox.bottom - inset('Bottom'),
        left: cardBox.left + inset('Left'),
        right: cardBox.right - inset('Right'),
      },
      chips: boxes.slice(1),
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  }, handles)
}

const inside = (inner: Box, outer: Box) =>
  inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom

for (const theme of ['dark', 'light'] as const) {
  for (const width of PHONE_WIDTHS) {
    test.describe(`vehicle method chips at ${width}px (${theme} theme)`, () => {
      test.use({ viewport: { width, height: 900 }, colorScheme: theme })

      for (const method of METHODS) {
        test(`with ${method} chosen, every chip stays inside the card's content and the page never scrolls sideways`, async ({ page }) => {
          const card = await goToPayingForIt(page)
          await chip(card, method).click()
          await expect(chip(card, method)).toHaveAttribute('aria-pressed', 'true')
          const { content, chips, pageOverflow } = await measure(page, card)
          expect(pageOverflow).toBeLessThanOrEqual(0)
          chips.forEach((box, i) => expect(inside(box, content), `${METHODS[i]} inside the card's content box`).toBe(true))
        })

        test(`${method} can be chosen from the keyboard, with its focus ring visible and inside the card`, async ({ page }) => {
          const card = await goToPayingForIt(page)
          const target = chip(card, method)
          await page.keyboard.press('Shift')
          await target.focus()
          await page.keyboard.press('Space')
          await expect(target).toHaveAttribute('aria-pressed', 'true')

          const ring = await target.evaluate((element) => {
            const style = getComputedStyle(element)
            const reach = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth)
            const rect = element.getBoundingClientRect()
            return {
              focusVisible: element.matches(':focus-visible'),
              outlineStyle: style.outlineStyle,
              box: { top: rect.top - reach, bottom: rect.bottom + reach, left: rect.left - reach, right: rect.right + reach },
            }
          })
          const { card: cardBox } = await measure(page, card)
          expect(ring.focusVisible).toBe(true)
          expect(ring.outlineStyle).toBe('solid')
          expect(inside(ring.box, cardBox), 'the focus ring inside the card').toBe(true)
        })
      }
    })
  }
}

test.describe('vehicle method chips on desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test('stay in one row of four equal chips', async ({ page }) => {
    const card = await goToPayingForIt(page)
    const { chips } = await measure(page, card)
    for (const box of chips) {
      expect(box.top).toBeCloseTo(chips[0].top, 0)
      expect(box.right - box.left).toBeCloseTo(chips[0].right - chips[0].left, 0)
    }
  })
})

test('at 320px the chips wrap into two rows of two', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 })
  const card = await goToPayingForIt(page)
  const { chips } = await measure(page, card)
  const [cash, pcp, hirePurchase, bankLoan] = chips
  expect(pcp.top).toBeCloseTo(cash.top, 0)
  expect(bankLoan.top).toBeCloseTo(hirePurchase.top, 0)
  expect(hirePurchase.top).toBeGreaterThan(cash.bottom)
})
