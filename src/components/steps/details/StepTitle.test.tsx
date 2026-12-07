// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { StepTitle } from './StepTitle'

// The Details step's title is the step's heading only when the goal has no
// price headline (#396). Either way it must look the same, so these pin the
// styles that make an h2 and a plain line render alike.

const HINT = 'Three to six months of essentials is the usual guide.'

describe('StepTitle', () => {
  afterEach(cleanup)

  it('renders an h2 when it is the heading', () => {
    render(<StepTitle title="How big a cushion?" hint={null} isHeading />)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('How big a cushion?')
  })

  it('renders no heading otherwise', () => {
    render(<StepTitle title="Holiday" hint={null} isHeading={false} />)
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.getByText('Holiday').tagName).toBe('SPAN')
  })

  it('keeps the hint beside the heading, out of its name', () => {
    render(<StepTitle title="How big a cushion?" hint={HINT} isHeading />)
    const heading = screen.getByRole('heading', { level: 2 })
    expect(heading.querySelector('button')).toBeNull()
    // Inline in the same row as the title.
    expect(heading.parentElement?.querySelector('button')).not.toBeNull()
  })

  it('shows no hint button when there is no hint', () => {
    render(<StepTitle title="Holiday" hint={null} isHeading={false} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([true, false])(
    'looks the same either way (heading: %s): the row sets size and weight, the title only inherits them',
    (isHeading) => {
      render(<StepTitle title="Title" hint={null} isHeading={isHeading} />)
      const title = screen.getByText('Title')
      expect(title.style.margin).toBe('0px')
      expect(title.style.fontSize).toBe('inherit')
      expect(title.style.fontWeight).toBe('inherit')
      const row = title.parentElement as HTMLElement
      expect(row.style.fontSize).toBe('18px')
      expect(row.style.fontWeight).toBe('800')
      expect(row.style.display).toBe('flex')
      expect(row.style.alignItems).toBe('center')
      expect(row.style.gap).toBe('8px')
    },
  )
})
