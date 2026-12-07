import { useState, type KeyboardEvent } from 'react'
import { MONEY_MAX, isNegativeMoney } from '../lib/fields'

// `min={0}` and `max={MONEY_MAX}` only affect the browser's validity styling
// — a typed or pasted value outside them still lands in the value, and num()
// would then hand the maths a figure the field disagrees with. Clamp both
// ends here so the two can never diverge. The rules themselves live in
// lib/fields so a shared link is held to the same standard.
//
// A negative becomes "0" (#30/#33). Anything above MONEY_MAX becomes
// MONEY_MAX rather than "0": a 300-digit paste is someone reaching for a very
// large number, and the cap is the largest one there is, whereas blanking it
// would lose what they typed (#354). A non-numeric paste is left alone — the
// number input shows it as empty, and num() reads it as 0, which is what an
// empty field means.
const clampMoney = (raw: string): string => {
  if (isNegativeMoney(raw)) return '0'
  const parsed = Number(raw.trim())
  return Number.isFinite(parsed) && parsed > MONEY_MAX ? String(MONEY_MAX) : raw
}

interface MoneyInputProps {
  /** `id` for the `<input>`, so a `<FieldLabel htmlFor>` can point at it. */
  id?: string
  /**
   * `id` of an element that names this input, for a field whose visible
   * question is a heading rather than a `<label>` — the Details step's price,
   * named by the goal's `priceHeadline`. Use instead of `id`, not as well.
   */
  ariaLabelledBy?: string
  /**
   * `id` of an element describing this input — supporting detail that is read
   * *after* the name, or on request, rather than as part of it. Used for a
   * field whose label carries an `InfoHint`, whose text belongs in the
   * description and not in the name.
   */
  ariaDescribedBy?: string
  value: string
  onChange: (value: string) => void
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  accentColor: string
  /**
   * Border colour while unfocused. Defaults to `accentColor`, so the
   * underline is the same colour focused or not — which is why a field left
   * on the default needs `focusRing` to show it has focus.
   */
  idleColor?: string
  /**
   * Show the shared keyboard focus ring (`:focus-visible` in index.css,
   * drawn in `--focus-ring`) instead of suppressing it. For the headline
   * price, salary and take-home inputs, whose underline keeps the accent
   * colour when focused and so gave no visible cue (#387). The small fields
   * leave it off: their underline darkens from `idleColor` on focus.
   */
  focusRing?: boolean
  fontSize: string
  fontWeight?: number
  fontFamily?: string
  borderWidth?: string
  prefixFontSize: string
  /** Nudges the "£" glyph to align with the input's baseline — varies per field size. */
  prefixTop: number
  paddingBottom: number
  /**
   * Room on the left for the "£" prefix. A number is pixels; a string is any
   * CSS length, which is how the headline fields pass a token that scales with
   * their font size, so the room kept for the "£" can't fall out of step with
   * the digits beside it and let the two overlap (#298).
   */
  paddingLeft: number | string
}

/**
 * A borderless, bottom-underlined numeric input with a static "£" prefix.
 * Reused (with different sizing) for the item price, take-home pay, and the
 * six optional budget fields.
 */
export function MoneyInput({
  id,
  ariaLabelledBy,
  ariaDescribedBy,
  value,
  onChange,
  onKeyDown,
  accentColor,
  idleColor = accentColor,
  fontSize,
  fontWeight = 800,
  fontFamily = 'var(--font-mono)',
  borderWidth = 'var(--border-width-underline-thick)',
  prefixFontSize,
  prefixTop,
  paddingBottom,
  paddingLeft,
  focusRing = false,
}: MoneyInputProps) {
  const [focused, setFocused] = useState(false)

  return (
    <div style={{ position: 'relative' }}>
      <span
        style={{
          position: 'absolute',
          left: 0,
          top: prefixTop,
          fontSize: prefixFontSize,
          fontWeight: 800,
          color: 'var(--text-tertiary-dim)',
        }}
      >
        £
      </span>
      <input
        id={id}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        type="number"
        min={0}
        max={MONEY_MAX}
        value={value}
        onChange={(e) => onChange(clampMoney(e.target.value))}
        onKeyDown={(e) => {
          // Block the minus sign at the keystroke, so "-500" can't be typed at
          // all — the paste path is covered by the onChange clamp instead.
          if (e.key === '-') e.preventDefault()
          onKeyDown?.(e)
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder="0"
        style={{
          width: '100%',
          boxSizing: 'border-box',
          // Longhands rather than the `padding` shorthand: `paddingLeft` may
          // be a `var(...)` token, and React applies a number as pixels for
          // either property, so neither needs converting here.
          paddingTop: 0,
          paddingRight: 0,
          paddingBottom,
          paddingLeft,
          fontSize,
          fontWeight,
          border: 'none',
          borderBottom: `${borderWidth} solid ${focused ? accentColor : idleColor}`,
          background: 'transparent',
          color: 'var(--text-primary)',
          fontFamily,
          // Left unset with `focusRing`, so the global :focus-visible rule
          // draws the ring; an inline `none` would beat it.
          outline: focusRing ? undefined : 'none',
        }}
      />
    </div>
  )
}
