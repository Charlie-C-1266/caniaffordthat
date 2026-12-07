import type { ReactNode } from 'react'
import { Icon } from './Icon'
import { NEW_TAB_SUFFIX } from './newTab'

/**
 * U+2060 WORD JOINER: zero-width, and forbids a line break on either side of
 * itself (UAX #14, rule LB11). Keeps the new-tab icon on the same line as the
 * last word of the link (#412).
 */
const WORD_JOINER = '\u2060'

interface TextLinkProps {
  href: string
  children: ReactNode
  /** Open in a new tab — for links that would otherwise lose a half-filled calculator or step away from the site. */
  newTab?: boolean
}

/**
 * The site's underlined in-text link, in the secondary text colour. One
 * component so the footer, the calculator's "how this is worked out" links and
 * the doc pages can't drift apart in how a link looks.
 *
 * A new-tab link says so (#379). Opening a new tab is deliberate, so a
 * half-filled calculator isn't lost, but a context change with no warning
 * fails WCAG 3.2.5 (technique G201): a screen-reader or magnifier user finds
 * "Back" does nothing. So the link's name ends with a visually-hidden
 * " (opens in a new tab)", and a small external-link icon, hidden from
 * assistive technology so the warning isn't read twice, shows it on screen.
 */
export function TextLink({ href, children, newTab = false }: TextLinkProps) {
  return (
    <a
      href={href}
      target={newTab ? '_blank' : undefined}
      rel={newTab ? 'noopener noreferrer' : undefined}
      style={{
        color: 'var(--text-secondary)',
        textDecoration: 'underline',
        // The warning is absolutely positioned, like anything `.visually-hidden`.
        // Anchored here, it stays inside whatever scrolls the link: otherwise a
        // link in a docs table wider than the phone screen placed it out past
        // the table's own scroller and widened the whole page.
        ...(newTab && { position: 'relative' }),
      }}
    >
      {children}
      {newTab && (
        <>
          {/*
           * The icon is an inline-block, and an inline-block is a line-break
           * opportunity on both sides, so a line could break between the text
           * and the icon: on `/sources/` at 320px four icons sat alone on the
           * next line, away from the words they mark (#412).
           *
           * The fix is this wrapper: a U+2060 WORD JOINER, which forbids a
           * break immediately before itself, and `nowrap`, which forbids the
           * one between the joiner and the icon. (The joiner alone is not
           * enough — Chromium still breaks between a joiner and an atomic
           * inline box. And it has to sit out here rather than inside the
           * inline-block, whose contents take no part in this line's
           * breaking.) With both boundaries closed, the line breaks at the
           * last space in the text instead, and the icon follows the word it
           * marks down to the next line.
           *
           * `aria-hidden`, so the joiner never reaches the link's accessible
           * name. The icon inside is hidden from assistive technology for its
           * own reason: the new-tab warning must not be read twice.
           */}
          <span aria-hidden="true" style={{ whiteSpace: 'nowrap' }}>
            {WORD_JOINER}
            <span style={{ display: 'inline-block', marginLeft: '0.2em', verticalAlign: '-0.1em' }}>
              <Icon name="external-link" size="0.85em" strokeWidth={2} />
            </span>
          </span>
          {/*
           * `display` stated as well as the class's own positioning. The
           * class makes this absolutely positioned, so it is already
           * block-level in the browser; saying so inline means the accessible
           * name keeps the warning as a separate word even where the
           * stylesheet isn't loaded, which is how the unit tests read it.
           */}
          <span className="visually-hidden" style={{ display: 'inline-block' }}>
            {NEW_TAB_SUFFIX}
          </span>
        </>
      )}
    </a>
  )
}
