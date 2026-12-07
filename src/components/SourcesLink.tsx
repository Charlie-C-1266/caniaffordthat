import { NEW_TAB_SUFFIX } from './newTab'

/**
 * Small persistent top-right link (styled to match "Start over") straight to
 * the sources & ethos page, which carries the full annotated source list.
 * Replaces the old in-app sources popover — one click, less chrome. Opens in
 * a new tab like the app's other doc links, so figures typed mid-flow aren't
 * lost to the navigation. Its name says so to a screen reader, as TextLink's
 * do (#379); the pill has no room for TextLink's icon, and none is needed to
 * keep the header row's widths at 320px as they are.
 */
export function SourcesLink() {
  return (
    <a
      href="/sources/"
      target="_blank"
      rel="noopener noreferrer"
      data-testid="sources-link"
      // The background, resting and hovered, is in index.css (`.pill-control`).
      className="pill-control"
      style={{
        display: 'inline-block',
        border: '1px solid var(--pill-border)',
        color: 'var(--text-primary)',
        fontSize: 'var(--pill-font-size)',
        fontWeight: 600,
        padding: 'var(--pill-padding-block) var(--pill-padding-inline)',
        borderRadius: 20,
        textDecoration: 'none',
        fontFamily: 'inherit',
        whiteSpace: 'nowrap',
      }}
    >
      {/* The space keeps the warning a separate word wherever a browser trims
          the hidden span's own leading space; at the end of the pill's one
          unwrapping line it takes up no room. */}
      Our sources <span className="visually-hidden">{NEW_TAB_SUFFIX}</span>
    </a>
  )
}
