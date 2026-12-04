import type { ReactNode } from 'react'
import { Icon } from './Icon'
import { NEW_TAB_SUFFIX } from './newTab'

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
          <span style={{ display: 'inline-block', marginLeft: '0.2em', verticalAlign: '-0.1em' }}>
            <Icon name="external-link" size="0.85em" strokeWidth={2} />
          </span>
          <span className="visually-hidden">{NEW_TAB_SUFFIX}</span>
        </>
      )}
    </a>
  )
}
