import { useEffect, useId, useRef, useState } from 'react'
import { tooltipShift, TOOLTIP_VIEWPORT_GUTTER } from '../lib/tooltipShift'
import { Icon } from './Icon'

/** The CSS custom property holding the tooltip's sideways shift, in px. */
const SHIFT_PROPERTY = '--info-hint-shift'

/**
 * Ref callback for the open tooltip that keeps it inside the viewport (#345).
 *
 * React calls it as the tooltip mounts, before the browser paints, so the
 * tooltip never flashes up in an overflowing position; it measures again if
 * the viewport is resized while the tooltip is open, and the cleanup it
 * returns (React 19 ref cleanup) stops listening once the tooltip unmounts.
 *
 * The shift goes into a CSS custom property, not React state: the tooltip's
 * `transform` reads it, React never manages that property so a re-render
 * can't reset it, and no second render is needed to apply it. Each pass zeroes
 * the shift before measuring, so the rectangle read is the centred one, whose
 * centre is the button's.
 *
 * `clientWidth` on the root element, not `innerWidth`: it leaves out a desktop
 * scrollbar, and on a phone it is the layout viewport the page scrolls
 * against, which is what the tooltip must not widen.
 *
 * Defined at module scope so its identity is stable: an inline callback would
 * be detached and reattached on every render.
 */
function keepInsideViewport(tooltip: HTMLSpanElement): () => void {
  const place = () => {
    tooltip.style.setProperty(SHIFT_PROPERTY, '0px')
    const rect = tooltip.getBoundingClientRect()
    const shift = tooltipShift({
      anchorCentre: rect.left + rect.width / 2,
      tooltipWidth: rect.width,
      viewportWidth: document.documentElement.clientWidth,
    })
    tooltip.style.setProperty(SHIFT_PROPERTY, `${shift}px`)
  }
  place()
  window.addEventListener('resize', place)
  return () => window.removeEventListener('resize', place)
}

interface InfoHintProps {
  /** The explanatory text revealed on hover, focus or tap, and read out as the button's accessible name. */
  text: string
  /** Diameter of the "?" affordance in pixels. */
  size?: number
}

/**
 * A small "?" affordance that reveals a short explanation on hover, keyboard
 * focus, or tap. Used to move supporting copy out of the main layout so a tile
 * stays compact while the detail remains one interaction away.
 *
 * However it was opened, the tooltip is dismissible with Escape without moving
 * the pointer or focus (WCAG 2.2 SC 1.4.13). Escape only closes it: focus stays
 * on the button, and a later focus, hover or click reopens it as usual.
 *
 * The tooltip is centred above the button, but slides sideways when that
 * would take it past either edge of the viewport (#345), so a hint near the
 * edge of a phone screen is neither cut off nor makes the page scroll.
 */
export function InfoHint({ text, size = 18 }: InfoHintProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement>(null)
  // True between a touchstart on the button and the click it resolves to.
  // Mobile browsers synthesize mouseenter/focus events *before* that click, so
  // without this guard a tap would open the tooltip via the synthetic hover
  // and then immediately toggle it shut again via the click. While set, only
  // the click itself may change `open`.
  const touchRef = useRef(false)
  // True from a tap's click until a real mouse next moves onto the button.
  // Chromium follows a tap's click with a synthetic mouseout (it shows in a
  // real browser, not in jsdom), and by then `touchRef` has been cleared, so
  // without this the tooltip a tap had just opened would close again at once.
  // It only guards mouseleave: a blur, an outside press, Escape or a second
  // tap still close a tapped-open tooltip as before.
  const tappedRef = useRef(false)
  // True from the moment the mouse moves onto the button until it leaves or
  // clicks (#330): the tooltip is open because of this pointer visit. A real
  // mouse click always arrives after that hover has already opened it, so a
  // plain toggle would shut it on the very click meant to read it. The click
  // handler uses this to keep the tooltip open, once, and then clears it so a
  // second click on the same visit toggles as usual. A ref rather than `onPointerDown` with
  // `pointerType === 'mouse'`, because it records that the pointer is resting
  // on an open tooltip, which is the thing the click needs to know: a tap
  // never sets it (see `onMouseEnter`) and a keyboard click is told apart by
  // its `detail`, so those still toggle exactly as before.
  const hoverOpenedRef = useRef(false)
  const tooltipId = useId()

  // Two while-open dismissals, both on `document`:
  //
  // - A tap-opened tooltip has no mouseleave to close it, so any press outside
  //   the component dismisses it. (Hover/focus opens still close themselves via
  //   mouseleave/blur; this listener is just harmless for those.)
  // - Escape dismisses it from the keyboard without moving the pointer or
  //   focus, which WCAG 2.2 SC 1.4.13 (Content on Hover or Focus) requires.
  //   Before #284 a keyboard or screen-magnifier user who tabbed onto a hint
  //   could only close the popover by tabbing away, leaving up to 260px of it
  //   covering the field above.
  //
  // Escape listens on `document` rather than via onKeyDown on the button for
  // the same reason the press does: a hover-opened tooltip leaves focus
  // wherever it already was, so a handler bound to the button would never see
  // the key. Both listeners only exist while `open`, so Escape is a no-op the
  // rest of the time. Neither blurs the button nor touches `touchRef`: focus
  // stays exactly where it was, and the tap flow from #31 is unaffected.
  //
  // The key event is left to propagate. Nothing else in the app acts on
  // Escape (the only other keydown handlers watch for Enter), so stopping it
  // would buy nothing and would quietly swallow the key from anything added
  // later.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: Event) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <span ref={rootRef} style={{ position: 'relative', display: 'inline-flex', verticalAlign: 'middle' }}>
      <button
        type="button"
        aria-label={text}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onTouchStart={() => {
          touchRef.current = true
        }}
        onMouseEnter={() => {
          if (touchRef.current) return
          tappedRef.current = false
          hoverOpenedRef.current = true
          setOpen(true)
        }}
        onMouseLeave={() => {
          hoverOpenedRef.current = false
          if (!touchRef.current && !tappedRef.current) setOpen(false)
        }}
        onFocus={() => {
          if (!touchRef.current) setOpen(true)
        }}
        onBlur={() => {
          if (!touchRef.current) setOpen(false)
        }}
        onClick={(event) => {
          // A pointer click (`detail` > 0; a keyboard Enter/Space click has
          // `detail === 0`) on a tooltip this hover visit opened keeps it open
          // rather than toggling it shut (#330). A tap never gets here with
          // the ref set, because `onMouseEnter` ignores the synthetic hover
          // a tap brings with it.
          const keepHoverOpen = hoverOpenedRef.current && event.detail > 0 && !touchRef.current
          hoverOpenedRef.current = false
          setOpen((current) => keepHoverOpen || !current)
          tappedRef.current = touchRef.current
          touchRef.current = false
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: size,
          height: size,
          padding: 0,
          border: 'none',
          borderRadius: '50%',
          background: 'transparent',
          color: 'var(--text-tertiary)',
          cursor: 'help',
          transition: 'color 0.15s ease',
        }}
      >
        <Icon name="help-circle" size={size} strokeWidth={2} />
      </button>
      {open && (
        <span
          ref={keepInsideViewport}
          id={tooltipId}
          role="tooltip"
          style={{
            position: 'absolute',
            bottom: `calc(100% + 10px)`,
            left: '50%',
            // Centred on the button, then moved by however much keeps it inside
            // the viewport (set by keepInsideViewport; 0 until measured).
            transform: `translateX(calc(-50% + var(${SHIFT_PROPERTY}, 0px)))`,
            width: 'max-content',
            // Never wider than the viewport less a gutter each side, so on the
            // narrowest phones there is always a position that fits.
            maxWidth: `min(260px, calc(100vw - ${2 * TOOLTIP_VIEWPORT_GUTTER}px))`,
            padding: '10px 12px',
            borderRadius: 10,
            background: 'var(--bg-dark-1)',
            border: '1px solid var(--tile-border-neutral)',
            boxShadow: 'var(--shadow-popover)',
            fontSize: 'var(--fs-helper)',
            fontWeight: 500,
            lineHeight: 1.45,
            color: 'var(--text-secondary)',
            textTransform: 'none',
            letterSpacing: 'normal',
            zIndex: 5,
            pointerEvents: 'none',
          }}
        >
          {text}
        </span>
      )}
    </span>
  )
}
