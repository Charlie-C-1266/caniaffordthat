// Shared constraints for the form fields that a "Copy result link" URL
// round-trips. The inputs that capture these values and `urlState`'s
// hydration of a shared link both read the rules below, so a crafted or
// stale link can't carry a value the UI itself would have refused.

/**
 * Whether a raw money-field string is negative. `MoneyInput` clamps these to
 * "0" at the keystroke and on paste so the figure on screen can never
 * disagree with the one `num()` hands the maths (see #30/#33). The
 * `startsWith` test is what catches "-" and "-0", which `Number(raw) < 0`
 * alone does not.
 */
export function isNegativeMoney(raw: string): boolean {
  return raw.trimStart().startsWith('-') || Number(raw) < 0
}

/**
 * The shapes an `<input type="number">` can actually display: digits with an
 * optional fraction and exponent (HTML's "valid floating-point number", minus
 * the sign, since negatives are refused separately). `Number()` is looser — it
 * also reads "+500", "0x1F4" and "500." as 500 — and the input blanks all
 * three, so a link carrying one would show an empty field while the maths
 * used the figure.
 */
const DISPLAYABLE_NUMBER = /^(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/

/**
 * The largest figure any money field will hold: £1bn.
 *
 * Money fields had no upper bound — `isMoneyValue` accepted any finite
 * number, and #127 deliberately kept "a very large but finite value" valid —
 * so `?itemPrice=1e308` wrote a 300-digit figure that `fmt` padded with
 * thousands separators. Three result spans ended around x = 3,160px on a
 * 375px viewport, and because the page doesn't scroll sideways the numbers
 * were simply cut off mid-figure. The old salary panel compounded it, quoting a
 * "£75,471,698,113,207,540,000,000,…  pay rise". It is the same failure the
 * unbounded `itemName` had before #127, and the same answer: a bound the
 * layout can live with.
 *
 * £1bn is the figure #354 suggested, and it is generous by a wide margin —
 * no UK affordability question this tool answers (a car, a holiday, a
 * wedding, a home project, a cash cushion) comes within three orders of
 * magnitude of it, while the longest figure it can produce, "£1,000,000,000",
 * is 14 characters, which the result card already handles. Raising or
 * lowering it is a one-line change here; every rule below and in urlState.ts
 * reads it.
 */
export const MONEY_MAX = 1_000_000_000

/**
 * Whether a raw money-field string is a figure the app is willing to hold:
 * non-blank, finite, not negative, no larger than `MONEY_MAX`, and in a form
 * the number input can display. A blank field is perfectly legitimate while
 * typing — the user has cleared it — but carries no figure in a shared link,
 * so hydration falls back to the field's default rather than displaying
 * nothing while the maths uses 0.
 *
 * Note `Number('')` and `Number(' ')` are both `0`, so the blank check has to
 * come before the numeric one.
 */
export function isMoneyValue(raw: string): boolean {
  const value = raw.trim()
  if (value === '') return false
  if (isNegativeMoney(value)) return false
  if (!DISPLAYABLE_NUMBER.test(value)) return false
  const parsed = Number(value)
  // The ceiling catches `1e308` the same way `Number.isFinite` catches
  // `1e999`: a shared link falls back to the field's default (#354).
  return Number.isFinite(parsed) && parsed <= MONEY_MAX
}

/**
 * Longest goal title the name input accepts, and the cap a shared link's
 * `itemName` is truncated to. Comfortably fits a real title ("Kitchen
 * extension deposit" is 26), while keeping an unbounded link from stretching
 * the result headline and card (`StandardResultCard`, `VehicleResultCard`).
 */
export const ITEM_NAME_MAX_LENGTH = 60

/**
 * Bidirectional-text controls: the marks (ALM, LRM, RLM), embeddings and
 * overrides (U+202A–U+202E) and isolates (U+2066–U+2069). They're invisible,
 * but the result card renders the title in the same line as its £ figure, so
 * an unclosed right-to-left override in a link's title reverses how that
 * figure reads ("£8,500" shows as "005,8£").
 */
const isBidiControl = (code: number) =>
  code === 0x061c || code === 0x200e || code === 0x200f || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)

/**
 * What to print where the goal's title is shown: the name the user gave, or
 * the goal's own name when they gave nothing worth showing.
 *
 * The trim is the point (#420). `state.itemName || fallback` let a name of
 * only spaces through, because `"   "` is truthy, so the result card's
 * GOAL/CAR row rendered as `"    — £1,000"` — a row that looks empty. Typing
 * spaces does it, and so does a shared link (`?itemName=%20%20%20`), since
 * `sanitiseItemName` strips control characters but deliberately leaves
 * ordinary whitespace alone so the field stays usable while being typed in.
 *
 * Trimming here rather than in the field or on hydration keeps "what is
 * stored" and "what is displayed" separate: someone typing `" Dining table"`
 * still sees their leading space in the input.
 */
export function displayItemName(itemName: string, fallback: string): string {
  return itemName.trim() || fallback
}

/**
 * Normalises a goal title from an untrusted source. The name is rendered as
 * React text, so there's no injection to escape here — this is about length
 * and legibility: strip control characters (C0, DEL and C1, which can't be
 * typed into the field and would render as blanks) and bidirectional-text
 * controls (which would reorder the line), then cap the length.
 *
 * Both steps work on code points rather than UTF-16 code units, so a title
 * ending in an emoji or other astral character is never cut in half into a
 * lone surrogate (which renders as a replacement glyph). That makes this
 * marginally more generous than the input's own `maxLength`, which the
 * browser counts in code units — erring towards keeping a character whole.
 */
export function sanitiseItemName(raw: string): string {
  return Array.from(raw)
    .filter((char) => {
      // Non-null rather than `?? 0`: Array.from splits into code points, so
      // every `char` is a non-empty string and codePointAt(0) is always
      // defined. The old fallback was unreachable by construction.
      const code = char.codePointAt(0)!
      return code > 0x1f && code !== 0x7f && !(code >= 0x80 && code <= 0x9f) && !isBidiControl(code)
    })
    .slice(0, ITEM_NAME_MAX_LENGTH)
    .join('')
}
