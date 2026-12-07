import { describe, it, expect } from 'vitest'
import { FIELD_GRID_STYLE } from './fieldGrid'

/*
 * #398. The two-column money-field grids set no alignment, so each field sat
 * straight under however tall its own label was. On a phone, where one label
 * wraps and the other doesn't, a pair of inputs side by side was about 17px
 * out of line. The rule lives in one place now; the call sites are checked in
 * BudgetStep.test.tsx and DetailsStep.test.tsx, and the real geometry in
 * e2e/money-field-alignment-narrow-viewport.spec.ts.
 */
describe('FIELD_GRID_STYLE', () => {
  it('aligns its rows to the bottom, so the inputs line up whatever the labels do', () => {
    expect(FIELD_GRID_STYLE.alignItems).toBe('end')
  })

  it('is the same two-column grid the three field groups already used', () => {
    expect(FIELD_GRID_STYLE.display).toBe('grid')
    expect(FIELD_GRID_STYLE.gridTemplateColumns).toBe('1fr 1fr')
    expect(FIELD_GRID_STYLE.columnGap).toBe(18)
  })

  it('leaves the row gap to each call site, which is where the three differ', () => {
    // Levelling them would move the desktop layout; see the module comment.
    expect(FIELD_GRID_STYLE.rowGap).toBeUndefined()
    expect(FIELD_GRID_STYLE.gap).toBeUndefined()
  })
})
