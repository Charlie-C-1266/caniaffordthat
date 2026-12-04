import { useEffect, useState } from 'react'

/**
 * Which way a scroller scrolls, for `useOverflow`. `'horizontal'` is the docs' wide
 * tables and formulas, which only scroll sideways; `'both'` is a box that also
 * scrolls down, such as the result's month-by-month table, which is held to a
 * fixed height.
 */
export type OverflowAxis = 'horizontal' | 'both'

/**
 * Whether an element currently has more content than it can show, so it is
 * scrollable right now — sideways, or with `axis: 'both'` in either direction.
 * Returns a ref callback to attach to the scroller, and that answer.
 *
 * Used to make scrollers focusable *only while they actually scroll* (#314,
 * #397). A keyboard user needs some way to reach a scroller whose hidden
 * content contains nothing focusable — Safari and older Chromium don't make
 * scrollers focusable on their own, so the rate and threshold columns of the
 * tax-band tables were simply out of reach, which is WCAG 2.1.1 and axe's
 * `scrollable-region-focusable`. On a wide screen the same table fits, and
 * an extra tab stop on it would be noise.
 *
 * A ResizeObserver rather than one measurement at mount: whether a table
 * overflows changes with the viewport and again when the web font loads, and
 * both resize the element without any React render to hang a re-measure off.
 * It watches the content (the scroller's first child) as well as the
 * scroller, because content can change size while the box holding it doesn't
 * — a fixed-height table gaining rows — and that changes the answer too.
 *
 * The element arrives through `useState` rather than `useRef` so the effect
 * re-runs when it is attached — a ref's `.current` changing wouldn't.
 */
export function useOverflow<T extends HTMLElement>(
  axis: OverflowAxis = 'horizontal',
): [ref: (node: T | null) => void, overflowing: boolean] {
  const [element, setElement] = useState<T | null>(null)
  const [overflowing, setOverflowing] = useState(false)

  useEffect(() => {
    // The first render, before the ref callback has run: nothing to measure yet.
    if (element === null) return

    const measure = () =>
      setOverflowing(element.scrollWidth > element.clientWidth || (axis === 'both' && element.scrollHeight > element.clientHeight))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    return () => observer.disconnect()
  }, [element, axis])

  return [setElement, overflowing]
}
