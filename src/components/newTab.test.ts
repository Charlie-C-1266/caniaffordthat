import { describe, it, expect } from 'vitest'
import { NEW_TAB_SUFFIX } from './newTab'

// A drift guard, in the spirit of iconRegistry.test.ts (#283). A link that
// opens a new tab has to say so (#379), and only TextLink and SourcesLink do.
// The old salary panel once hand-rolled its own `<a target="_blank">`, copying
// TextLink's styles and missing anything TextLink later learnt. This fails
// when any other non-test source opens a new tab itself, so the next one goes
// through TextLink too.
const SOURCES = import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

/** The app's own source, less the tests and test helpers. */
const searchable = Object.entries(SOURCES).filter(([path]) => !/\.test\.(ts|tsx)$/.test(path) && !path.startsWith('/src/test/'))

describe('links that open a new tab', () => {
  it('reads the app source it searches', () => {
    // Without this the assertion below would pass vacuously if the glob ever
    // stopped matching.
    expect(searchable.length).toBeGreaterThan(50)
    expect(searchable.map(([path]) => path)).toContain('/src/components/result/CloseTheGap.tsx')
  })

  it('are opened only by TextLink and SourcesLink, which both warn', () => {
    const opening = searchable.filter(([, text]) => text.includes('_blank')).map(([path]) => path)
    expect(opening.toSorted()).toEqual(['/src/components/SourcesLink.tsx', '/src/components/TextLink.tsx'])
  })

  it('warn in words a screen reader reads after the link text', () => {
    expect(NEW_TAB_SUFFIX).toBe(' (opens in a new tab)')
  })
})
