import { useEffect, useState } from 'react'
import { CARD_STEP_X_VAR, CARD_WIDTH_VAR, cardReach } from './cardGeometry'

/**
 * How many places either side of centre a goal card can sit and still lie
 * wholly inside the carousel stage, measured live. Returns a ref callback for
 * the stage and that number (see cardReach), which GoalCard uses to keep
 * clipped cards out of the tab order (#386).
 *
 * The card width and step come from the stage's own computed custom
 * properties, so the answer follows index.css's narrow-viewport geometry
 * without repeating its breakpoint here. A ResizeObserver rather than one
 * measurement at mount, as in useOverflowX: the stage's width changes with
 * the viewport without any React render to hang a re-measure off.
 *
 * Starts at 0, only the focused card in the tab order, until the stage has
 * been measured.
 */
export function useCardReach(): [ref: (node: HTMLDivElement | null) => void, reach: number] {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [reach, setReach] = useState(0)

  useEffect(() => {
    // The first render, before the ref callback has run: nothing to measure yet.
    if (element === null) return

    const measure = () => {
      const style = getComputedStyle(element)
      const cardWidth = Number.parseFloat(style.getPropertyValue(CARD_WIDTH_VAR))
      const stepX = Number.parseFloat(style.getPropertyValue(CARD_STEP_X_VAR))
      setReach(cardReach(element.clientWidth, cardWidth, stepX))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])

  return [setElement, reach]
}
