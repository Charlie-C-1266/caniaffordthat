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
    expect(screen.getByRole('link').textContent).toBe('How we estimate this (opens in a new tab)')
    expect(hiddenParts(link).map((el) => el.textContent)).toEqual([' (opens in a new tab)'])
    // The icon is for sighted users only, so the warning isn't read twice.
    const icon = link.querySelector('svg')
    expect(icon?.getAttribute('aria-hidden')).toBe('true')
    expect(icon?.classList.contains('lucide-external-link')).toBe(true)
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
