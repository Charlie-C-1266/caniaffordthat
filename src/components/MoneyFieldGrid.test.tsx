// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { MoneyFieldGrid } from './MoneyFieldGrid'

// The one grid the Budget step's two groups and the emergency fund's
// essentials share (#398), so their columns and spacing can't drift apart.

/** The grid element itself. */
const gridOf = (container: HTMLElement) => container.firstElementChild as HTMLElement

describe('MoneyFieldGrid', () => {
  afterEach(cleanup)

  it('lays its fields out in two equal columns, 18px apart, with the row gap it is given', () => {
    const { container } = render(
      <MoneyFieldGrid rowGap={16}>
        <span>a</span>
      </MoneyFieldGrid>,
    )
    const grid = gridOf(container)
    expect(grid.style.display).toBe('grid')
    expect(grid.style.gridTemplateColumns).toBe('1fr 1fr')
    expect(grid.style.columnGap).toBe('18px')
    expect(grid.style.rowGap).toBe('16px')
    expect(grid.style.marginBottom).toBe('')
    expect(grid.textContent).toBe('a')
  })

  it('takes an optional space below it', () => {
    const { container } = render(
      <MoneyFieldGrid rowGap={14} marginBottom={20}>
        <span>a</span>
      </MoneyFieldGrid>,
    )
    expect(gridOf(container).style.rowGap).toBe('14px')
    expect(gridOf(container).style.marginBottom).toBe('20px')
  })
})
