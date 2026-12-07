import type { ReactNode } from 'react'
import { MoneyFieldGridContext } from './moneyFieldGridContext'

interface MoneyFieldGridProps {
  children: ReactNode
  /** Space between one row of fields and the next, in pixels. */
  rowGap: number
  /** Space below the grid, in pixels. */
  marginBottom?: number
}

/**
 * The two-column grid of small money fields: the Budget step's outgoings and
 * "Money you're already putting away", and the emergency fund's essentials.
 *
 * On a phone one label in a row can wrap onto two lines while its neighbour
 * stays on one. Each field used to stack its input straight under its own
 * label, so the two inputs sat about 17px out of line (#398). Each
 * `LabeledMoneyField` in here spans two of the grid's rows as a subgrid, one
 * for its label and one for its input, so the inputs in a row share a row
 * and always start level. Anything under an input, such as the savings-rate
 * caption, sits in the input's row below it, so it can't push the input down.
 *
 * One component so the three grids can't drift apart again.
 */
export function MoneyFieldGrid({ children, rowGap, marginBottom }: MoneyFieldGridProps) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', rowGap, columnGap: 18, marginBottom }}>
      <MoneyFieldGridContext value={true}>{children}</MoneyFieldGridContext>
    </div>
  )
}
