// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { TextLink } from './TextLink'
import { DataTable } from '../docs/article/DataTable'
import { ExternalLink } from '../docs/article/ExternalLink'
import { installResizeObserver } from '../test/resizeObserver'
import { newTabName } from '../test/newTabName'

// The one underlined in-text link the footer, the calculator's "how this is
// worked out" links and the doc pages share. Its only branch is `newTab`, and
// that branch carries the security-relevant half: a new tab without
// rel="noopener" hands the opened page a live window.opener handle back to ours.
// Since #379 it also carries the warning that the link opens a new tab.

/** The link's visually-hidden parts: the new-tab warning, when there is one. */
const hiddenParts = (link: HTMLElement) => Array.from(link.querySelectorAll('.visually-hidden'))

/** A new-tab link, for the #412 cases below. */
const renderNewTab = (label = 'How we estimate this') =>
  render(
    <TextLink href="/methodology/vehicle/" newTab>
      {label}
    </TextLink>,
  )

/** The wrapper that closes both line-break opportunities round the new-tab icon (#412). */
const iconWrapper = (link: HTMLElement) => link.querySelector<HTMLElement>('span[aria-hidden="true"]')

describe('TextLink', () => {
  afterEach(cleanup)

  it('opens in the same tab by default, with no target, rel or new-tab warning', () => {
    render(<TextLink href="/sources/">see our sources &amp; ethos page</TextLink>)
    const link = screen.getByRole('link', { name: 'see our sources & ethos page' })
    expect(link.getAttribute('href')).toBe('/sources/')
    expect(link.hasAttribute('target')).toBe(false)
    expect(link.hasAttribute('rel')).toBe(false)
    expect(hiddenParts(link)).toEqual([])
    expect(link.querySelector('svg')).toBeNull()
    expect(link.textContent).toBe('see our sources & ethos page')
  })

  it('opens in a new tab behind the full noopener/noreferrer guard when asked', () => {
    render(
      <TextLink href="/methodology/vehicle/" newTab>
        How we estimate this
      </TextLink>,
    )
    const link = screen.getByRole('link', { name: newTabName('How we estimate this') })
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('says it opens a new tab in a visually-hidden suffix, and shows an icon hidden from screen readers (#379)', () => {
    render(
      <TextLink href="/methodology/vehicle/" newTab>
        How we estimate this
      </TextLink>,
    )
    const link = screen.getByRole('link')
    expect(link.getAttribute('aria-label')).toBeNull()
    // The name comes from the link's own text, not an aria-label. The zero-width
    // word joiner that keeps the icon on the line (#412) is dropped here: it is
    // in the markup but aria-hidden, so it never reaches the name — the
    // accessible-name assertions above and below are what pin that.
    expect(screen.getByRole('link').textContent?.replaceAll('\u2060', '')).toBe('How we estimate this (opens in a new tab)')
    expect(hiddenParts(link).map((el) => el.textContent)).toEqual([' (opens in a new tab)'])
    // The icon is for sighted users only, so the warning isn't read twice.
    const icon = link.querySelector('svg')
    expect(icon?.getAttribute('aria-hidden')).toBe('true')
    expect(icon?.classList.contains('lucide-external-link')).toBe(true)
  })

  // #412: the icon was an inline-block straight after the text, and a line
  // could break between the two — on /sources/ at 320px four icons sat alone
  // on the next line, away from the words they mark.
  describe('the icon cannot wrap away from the link text (#412)', () => {
    /** The zero-width character that forbids a line break on either side of itself. */
    const WORD_JOINER = '\u2060'

    it('wraps the icon in a nowrap span that starts with a word joiner', () => {
      renderNewTab()
      const wrapper = iconWrapper(screen.getByRole('link'))

      // nowrap closes the boundary between the joiner and the icon; the
      // joiner closes the one in front of itself.
      expect(wrapper?.style.whiteSpace).toBe('nowrap')
      expect(wrapper?.firstChild?.textContent).toBe(WORD_JOINER)
      // The icon comes straight after it, still an inline-block.
      const iconBox = wrapper?.querySelector('svg')?.parentElement
      expect(iconBox?.style.display).toBe('inline-block')
      expect(wrapper?.textContent).toBe(WORD_JOINER)
    })

    it('keeps the joiner out of the accessible name', () => {
      renderNewTab()

      // The name-based query is the assertion: it would not match if the
      // joiner were part of the name.
      expect(screen.getByRole('link', { name: newTabName('How we estimate this') })).toBeDefined()
      expect(iconWrapper(screen.getByRole('link'))?.getAttribute('aria-hidden')).toBe('true')
    })

    it('works for a one-word link, where there is nothing else on the line', () => {
      renderNewTab('Sources')

      const link = screen.getByRole('link', { name: newTabName('Sources') })
      expect(iconWrapper(link)?.firstChild?.textContent).toBe(WORD_JOINER)
      expect(link.querySelector('svg')).not.toBeNull()
    })

    it('leaves a same-tab link with no joiner and no icon at all', () => {
      render(<TextLink href="/sources/">see our sources</TextLink>)
      const link = screen.getByRole('link', { name: 'see our sources' })

      expect(link.textContent).toBe('see our sources')
      expect(link.querySelector('span[aria-hidden="true"]')).toBeNull()
      expect(link.querySelector('svg')).toBeNull()
    })

    it('keeps punctuation written after the link outside it, and the icon inside', () => {
      // The /methodology/vehicle/ case: "(see MoneyHelper's PCP guide)."
      render(
        <p>
          (see{' '}
          <TextLink href="https://example.test/pcp" newTab>
            MoneyHelper&apos;s PCP guide
          </TextLink>
          ).
        </p>,
      )
      const link = screen.getByRole('link', { name: newTabName("MoneyHelper's PCP guide") })

      expect(link.querySelector('svg')).not.toBeNull()
      // The closing bracket is the paragraph's, not the link's: the link's own
      // visible text (the hidden warning aside) ends at the guide's name, and
      // the icon is still inside the anchor with the joiner before it.
      for (const hidden of hiddenParts(link)) hidden.remove()
      expect(link.textContent?.replaceAll('\u2060', '')).toBe("MoneyHelper's PCP guide")
      expect(screen.getByText(/\)\./)).toBeDefined()
    })
  })

  it('anchors the hidden warning to a new-tab link, so it scrolls with the link and not the page', () => {
    // `.visually-hidden` is absolutely positioned. With no positioned
    // ancestor, a warning in a docs table wider than a phone escaped the
    // table's scroller and widened the page (e2e/new-tab-links.spec.ts).
    render(
      <>
        <TextLink href="/a">same tab</TextLink>
        <TextLink href="/b" newTab>
          new tab
        </TextLink>
      </>,
    )
    expect(screen.getByRole('link', { name: newTabName('new tab') }).style.position).toBe('relative')
    expect(screen.getByRole('link', { name: 'same tab' }).style.position).toBe('')
  })

  it('adds exactly one suffix to children that are a fragment of text and elements', () => {
    const pct = '15%'
    render(
      <TextLink href="https://www.gov.uk/" newTab>
        <>
          Up to <strong>{pct}</strong> a year
        </>
      </TextLink>,
    )
    const link = screen.getByRole('link', { name: newTabName('Up to 15% a year') })
    expect(hiddenParts(link)).toHaveLength(1)
    expect(link.querySelectorAll('svg')).toHaveLength(1)
  })

  it('names an ExternalLink inside a DataTable cell, row header included, with one suffix', () => {
    installResizeObserver()
    render(
      <DataTable
        head={['Source', 'Used for']}
        rows={[
          [
            <ExternalLink key="tax" href="https://www.gov.uk/income-tax-rates">
              Income Tax rates
            </ExternalLink>,
            'The bands',
          ],
        ]}
      />,
    )
    const link = screen.getByRole('link', { name: newTabName('Income Tax rates') })
    expect(hiddenParts(link)).toHaveLength(1)
    expect(screen.getByRole('rowheader', { name: newTabName('Income Tax rates') })).toBeTruthy()
  })

  it('looks the same either way: underlined, in the secondary text colour', () => {
    render(
      <>
        <TextLink href="/a">same tab</TextLink>
        <TextLink href="/b" newTab>
          new tab
        </TextLink>
      </>,
    )
    for (const name of ['same tab', newTabName('new tab')]) {
      const { style } = screen.getByRole('link', { name })
      expect(style.textDecoration).toBe('underline')
      expect(style.color).toBe('var(--text-secondary)')
    }
  })
})
