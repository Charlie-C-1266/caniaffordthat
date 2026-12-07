import { createContext } from 'react'

/**
 * True inside a `MoneyFieldGrid`. A `LabeledMoneyField` reads it to lay its
 * label and input out on the grid's shared rows, so the inputs in a row line
 * up whatever their labels wrap to (#398). Outside a grid it stays false and
 * the field lays out as a plain block.
 */
export const MoneyFieldGridContext = createContext(false)
