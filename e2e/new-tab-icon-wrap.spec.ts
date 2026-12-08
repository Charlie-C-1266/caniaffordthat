import { test, expect, type Page } from '@playwright/test'
import { goToPlan, goToResult } from './helpers'

/*
 * #412. The new-tab ↗ icon is an inline-block placed after the link's text,
 * and an inline-block is a line-break opportunity on both sides. At narrow
 * widths the icon broke onto a line of its own, away from the words it marks:
 * four links on /sources/ at 320px, "MoneyHelper's PCP guide" on
 * /methodology/vehicle/, and "See how this is worked out" on the result.
 *
 * Measured the way the issue asks: a Range over the link's visible text gives
 * the rects of the line boxes the text occupies, and the icon has to share one
 * of them. jsdom can't do this — it lays nothing out — so it lives here.
 */

const DOCS_PAGES = ['/sources/', '/methodology/vehicle/', '/methodology/salary/'] as const
const PHONE_WIDTHS = [320, 360, 390] as const

interface IconLine {
  /** The link's visible text, for a readable failure message. */
  label: string
  /** How many line boxes the visible text occupies. */
  textLines: number
  /** Whether the icon's box overlaps one of them vertically. */
  sharesALine: boolean
}

/**
 * For every new-tab link on the page: does its ↗ icon sit on a line box the
 * link's own text also occupies?
 *
 * The word joiner is inside an `aria-hidden` span, and so is the icon, so
 * excluding aria-hidden text nodes is what keeps this honest — otherwise the
 * joiner's own rect would sit beside the icon and every link would pass.
 */
function iconLines(page: Page): Promise<IconLine[]> {
  return page.evaluate(() => {
    const out: IconLine[] = []
    for (const link of document.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')) {
      const icon = link.querySelector('svg')
      if (!icon || !link.getClientRects().length) continue
      const iconRect = icon.getBoundingClientRect()

      const textRects: DOMRect[] = []
      const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const node = walker.currentNode
        // Not the hidden warning, and not the zero-width word joiner.
        if (node.parentElement?.closest('.visually-hidden, [aria-hidden="true"]')) continue
        if (!node.textContent?.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        textRects.push(...Array.from(range.getClientRects()))
      }

      out.push({
        label: (link.textContent ?? '').replaceAll('⁠', '').trim().slice(0, 60),
        textLines: textRects.length,
        // Any vertical overlap at all means the two are on the same line box.
        sharesALine: textRects.some((r) => Math.min(r.bottom, iconRect.bottom) - Math.max(r.top, iconRect.top) > 0),
      })
    }
    return out
  })
}

/** Asserts every new-tab icon on the current page shares a line with its text. */
async function expectIconsOnTheirTextLine(page: Page, atLeast: number) {
  const lines = await iconLines(page)
  expect(lines.length).toBeGreaterThanOrEqual(atLeast)
  for (const line of lines) {
    // A link whose text produced no rects would make sharesALine vacuously
    // false, so this says which of the two went wrong.
    expect(line.textLines, `no text rects for "${line.label}"`).toBeGreaterThan(0)
    expect(line.sharesALine, `the ↗ icon wrapped away from "${line.label}"`).toBe(true)
  }
}

for (const width of PHONE_WIDTHS) {
  test.describe(`new-tab icons at ${width}px`, () => {
    for (const path of DOCS_PAGES) {
      test(`stay on their text's line on ${path}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 })
        await page.goto(path)

        // Every docs page carries several external links, so a selector that
        // quietly matched nothing would be caught here.
        await expectIconsOnTheirTextLine(page, 3)
        // And the fix must not widen the page (#314's scroller still holds).
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        expect(overflow).toBeLessThanOrEqual(0)
      })
    }
  })
}

test.describe('new-tab icons on the result card', () => {
  test('the "how the pay rise is worked out" icon stays on its line at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 })
    // A plan judged "No", so the "Close the gap" panel and its link show (#443).
    await goToPlan(page, { itemPrice: '50000', takeHome: '1000' })
    await goToResult(page)

    await expectIconsOnTheirTextLine(page, 1)
  })
})

test.describe('new-tab icons at 768px', () => {
  test('stay on their line where the issue also saw them break', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 })
    await page.goto('/sources/')

    await expectIconsOnTheirTextLine(page, 3)
  })
})

test.describe('new-tab icon inside a docs table scroller', () => {
  test('adds no sideways page scroll at 320px', async ({ page }) => {
    // #314 gave the wide docs tables their own scroller; a link inside one
    // must not push the page itself wider.
    await page.setViewportSize({ width: 320, height: 900 })
    await page.goto('/sources/')

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await expectIconsOnTheirTextLine(page, 3)
  })
})
