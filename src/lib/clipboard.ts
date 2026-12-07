/**
 * Copies text to the clipboard, falling back to the legacy `execCommand`
 * technique when the async Clipboard API isn't available (older browsers,
 * or non-HTTPS/non-localhost contexts where it's disabled) or throws (e.g.
 * permission denied). Returns whether the copy actually succeeded, so
 * callers don't show a false "copied" confirmation.
 *
 * The fallback has to focus a throwaway `<textarea>` for `execCommand` to copy
 * from, so it puts focus back where it found it (#410). Without that, focus
 * dropped to `<body>` and the next Tab restarted from the top of the page —
 * from "Copy result link" it jumped to the header instead of reaching "Pick
 * another goal", which is WCAG 2.4.3 (Focus Order). The clipboard path is
 * unaffected: it never moves focus.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to the legacy technique below.
    }
  }

  // Read before the textarea steals focus. `activeElement` is `<body>` when
  // nothing is focused (and can be null while the document is unloading), so
  // the restore below is guarded rather than assumed.
  const previouslyFocused = document.activeElement

  const textarea = document.createElement('textarea')
  textarea.value = text
  // Read-only so a phone doesn't flash its on-screen keyboard up for a field
  // the user never sees. `select()` and `execCommand('copy')` both still work.
  textarea.readOnly = true
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()

  let succeeded = false
  try {
    succeeded = document.execCommand('copy')
  } catch {
    succeeded = false
  } finally {
    // In a `finally` so the textarea goes and focus comes back even when
    // `execCommand` throws (an API present but disabled by policy).
    textarea.remove()
    // `preventScroll` so restoring focus can't jump the page to the element
    // the user was already looking at.
    if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus({ preventScroll: true })
  }
  return succeeded
}
