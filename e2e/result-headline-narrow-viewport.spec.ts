import { test, expect, type Page } from '@playwright/test'

// #361: the result headline was a fixed 42px. At 320px the card leaves it
// about 214px, so everyday figures ran past their box — "£20,833/mo" by 30px,
// ending 1px from the card's border — and the how-long headline broke over up
// to four lines with its "—" stranded on one. A price can now reach
// £1,000,000,000 (MONEY_MAX), so the largest figure has to fit too.

/** The month, 0–11, that a plan `n` months from now ends in. */
const monthIn = (n: number) => (new Date().getMonth() + n) % 12

/** The fewest months, at least 10, from now to a September — so the headline reads "N months — September YYYY" with a two-digit N. */
function monthsToSeptember(): number {
  let n = 10
  while (monthIn(n) !== 8) n++
  return n
}

const SEPTEMBER_MONTHS = monthsToSeptember()

/** The headlines to fit, as share links, with what each must read. */
const HEADLINES = [
  // The repro from the issue: £250,000 over 12 months at 0%.
  {
    name: 'a £20,833/mo finance plan',
    url: '/?goalId=big&mode=monthly&itemPrice=250000&takeHome=9000&term=12&growth=0',
    text: /^£20,833\/mo$/,
  },
  // An ordinary plan: £25,000 over 12 months.
  {
    name: 'a typical £2,083/mo plan',
    url: '/?goalId=big&mode=monthly&itemPrice=25000&takeHome=4000&term=12&growth=0',
    text: /^£2,083\/mo$/,
  },
  // The largest a price can be, saved for in a single month.
  {
    name: 'the largest figure a price allows',
    url: '/?goalId=big&mode=save&saveFlavor=goal&itemPrice=1000000000&takeHome=9000&goalMonths=1',
    text: /^£1,000,000,000\/mo$/,
  },
  // A how-long plan ending in September, the longest month name.
  {
    name: 'a how-long plan ending in September',
    url: `/?goalId=big&mode=save&saveFlavor=duration&itemPrice=${SEPTEMBER_MONTHS * 100}&takeHome=2000&rateMode=amount&monthlyAmount=100&growth=0`,
    text: new RegExp(`^${SEPTEMBER_MONTHS}\\smonths\\s— September\\s\\d{4}$`),
  },
  // The emergency fund's how-long headline: a £1,500 cushion at £100 a month.
  {
    name: 'the emergency fund’s how-long headline',
    url: '/?goalId=emergency&mode=save&saveFlavor=duration&takeHome=2000&housing=500&coverMonths=3&rateMode=amount&monthlyAmount=100&growth=0',
    text: /^15\smonths\s— [A-Z][a-z]+\s\d{4}$/,
  },
] as const

/** Opens a share link and jumps to the result. */
async function openResult(page: Page, url: string) {
  await page.goto(url)
  await page.getByLabel('Step progress').getByRole('button', { name: 'Result', exact: true }).click()
  await page.getByText('Copy result link').waitFor()
}

/** The result headline, the result step's only h2 that is a figure or a date. */
const headline = (page: Page) => page.getByRole('heading', { level: 2 }).and(page.locator('.mono'))

/**
 * One settled read of the headline against its card: its scroll and client
 * widths, its box, its font size and line height, and the card's border box.
 * The card is the nearest ancestor with a border.
 */
async function measureHeadline(page: Page) {
  return headline(page).evaluate((element) => {
    let card: Element | null = element.parentElement
    while (card && getComputedStyle(card).borderTopStyle === 'none') card = card.parentElement
    if (!card) throw new Error('expected the headline to sit inside a bordered card')
    const style = getComputedStyle(element)
    const own = element.getBoundingClientRect()
    const border = card.getBoundingClientRect()
    const borderWidth = parseFloat(getComputedStyle(card).borderLeftWidth)
    return {
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      left: own.left,
      right: own.right,
      height: own.height,
      fontSize: parseFloat(style.fontSize),
      lineHeight: parseFloat(style.lineHeight),
      cardInnerLeft: border.left + borderWidth,
      cardInnerRight: border.right - borderWidth,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
}

for (const width of [320, 360, 375]) {
  test.describe(`the result headline at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    for (const { name, url, text } of HEADLINES) {
      test(`${name} fits inside its card`, async ({ page }) => {
        await openResult(page, url)
        await expect(headline(page)).toHaveText(text)

        const m = await measureHeadline(page)
        // No text runs past the headline's own box…
        expect(m.scrollWidth, 'headline scrollWidth').toBeLessThanOrEqual(m.clientWidth)
        // …and the box sits inside the card, clear of its border.
        expect(m.left).toBeGreaterThanOrEqual(m.cardInnerLeft)
        expect(m.right).toBeLessThanOrEqual(m.cardInnerRight)
        // Nor does anything push the page sideways.
        expect(m.pageOverflow).toBeLessThanOrEqual(0)
      })
    }
  })
}

test.describe('the how-long headline at 320px', () => {
  test.use({ viewport: { width: 320, height: 900 } })

  for (const { name, url } of HEADLINES.filter((h) => h.name.includes('how-long'))) {
    test(`${name} takes at most two lines, breaking only after the dash`, async ({ page }) => {
      await openResult(page, url)
      const m = await measureHeadline(page)

      // Two lines at most: "N months —" and "Month YYYY". Half a line of
      // slack for rounding, well short of a third line.
      expect(m.height / m.lineHeight, 'lines in the headline').toBeLessThan(2.5)

      // And the dash ends the first line rather than starting the second, or
      // sitting alone: the text before it on its line is the count and "months".
      const firstLine = await headline(page).evaluate((element) => {
        const range = document.createRange()
        const text = element.firstChild
        if (!text) return ''
        const firstTop = (() => {
          range.setStart(text, 0)
          range.setEnd(text, 1)
          return range.getBoundingClientRect().top
        })()
        let end = 0
        const length = text.textContent?.length ?? 0
        while (end < length) {
          range.setStart(text, end)
          range.setEnd(text, end + 1)
          if (range.getBoundingClientRect().top > firstTop + 1) break
          end++
        }
        return (text.textContent ?? '').slice(0, end)
      })
      expect(firstLine.trim()).toMatch(/^\d+\smonths?\s—$/)
    })
  }
})

test.describe('a short headline on a phone', () => {
  test.use({ viewport: { width: 320, height: 900 } })

  test('scales with the viewport rather than holding 42px', async ({ page }) => {
    // "£2,083/mo" would just fit at 42px, but the design size is fluid on a
    // phone: 11vw, 35.2px at 320px (--fs-result-headline).
    await openResult(page, HEADLINES[1].url)
    const m = await measureHeadline(page)

    expect(m.fontSize).toBeCloseTo(35.2, 1)
  })
})

test.describe('the result headline on a wider screen', () => {
  for (const width of [601, 1280]) {
    test(`keeps its 42px design size at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openResult(page, HEADLINES[0].url)
      const m = await measureHeadline(page)

      expect(m.fontSize).toBe(42)
      expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth)
    })
  }
})
