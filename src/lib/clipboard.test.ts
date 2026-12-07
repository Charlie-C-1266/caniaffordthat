// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { copyToClipboard } from './clipboard'

const originalClipboard = navigator.clipboard

function stubClipboard(value: Partial<Clipboard> | undefined) {
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true, writable: true })
}

// jsdom doesn't implement `execCommand` at all, so `vi.spyOn` (which requires
// the property to already exist) fails — define it fresh instead.
function stubExecCommand(returnValue: boolean) {
  const fn = vi.fn().mockReturnValue(returnValue)
  Object.defineProperty(document, 'execCommand', { value: fn, configurable: true, writable: true })
  return fn
}

afterEach(() => {
  stubClipboard(originalClipboard)
  vi.restoreAllMocks()
})

describe('copyToClipboard', () => {
  it('uses the async Clipboard API when available and succeeds', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    stubClipboard({ writeText })

    const result = await copyToClipboard('hello')

    expect(result).toBe(true)
    expect(writeText).toHaveBeenCalledExactlyOnceWith('hello')
  })

  it('falls back to execCommand when the Clipboard API is unavailable', async () => {
    stubClipboard(undefined)
    const execCommand = stubExecCommand(true)

    const result = await copyToClipboard('hello')

    expect(result).toBe(true)
    expect(execCommand).toHaveBeenCalledWith('copy')
  })

  it('falls back to execCommand when the Clipboard API rejects', async () => {
    stubClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) })
    stubExecCommand(true)

    const result = await copyToClipboard('hello')

    expect(result).toBe(true)
  })

  it('returns false rather than a false positive when both paths fail', async () => {
    stubClipboard(undefined)
    stubExecCommand(false)

    const result = await copyToClipboard('hello')

    expect(result).toBe(false)
  })

  it('resolves to false when execCommand throws (API present but disabled)', async () => {
    stubClipboard(undefined)
    const fn = vi.fn().mockImplementation(() => {
      throw new Error('execCommand disabled')
    })
    Object.defineProperty(document, 'execCommand', { value: fn, configurable: true, writable: true })

    const result = await copyToClipboard('hello')

    expect(result).toBe(false)
    expect(fn).toHaveBeenCalledWith('copy')
    // The temporary textarea must still be cleaned up on the throwing path.
    expect(document.querySelectorAll('textarea')).toHaveLength(0)
  })

  it('cleans up the temporary textarea it creates for the fallback', async () => {
    stubClipboard(undefined)
    stubExecCommand(true)

    await copyToClipboard('hello')

    expect(document.querySelectorAll('textarea')).toHaveLength(0)
  })

  it('makes the temporary textarea read-only, so no on-screen keyboard flashes up', async () => {
    stubClipboard(undefined)
    let readOnly: boolean | undefined
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      writable: true,
      // Read it while the textarea is still in the DOM and focused.
      value: vi.fn().mockImplementation(() => {
        readOnly = document.querySelector('textarea')?.readOnly
        return true
      }),
    })

    await copyToClipboard('hello')

    expect(readOnly).toBe(true)
  })
})

/*
 * #410. The fallback has to focus a throwaway textarea for `execCommand` to
 * copy from. It used to leave focus on `<body>` once that textarea was
 * removed, so the next Tab restarted at the top of the page: from "Copy
 * result link" it reached the header rather than "Pick another goal" — WCAG
 * 2.4.3 (Focus Order), and it only happened in the cases hardest to notice
 * (plain http, an older browser, clipboard permission denied).
 */
/** A focused button standing in for "Copy result link". */
function focusedButton() {
  const button = document.createElement('button')
  document.body.appendChild(button)
  button.focus()
  expect(document.activeElement).toBe(button)
  return button
}

describe('copyToClipboard focus restoration (#410)', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('restores focus when the Clipboard API is absent', async () => {
    const button = focusedButton()
    stubClipboard(undefined)
    stubExecCommand(true)

    await copyToClipboard('hello')

    expect(document.activeElement).toBe(button)
  })

  it('restores focus when writeText rejects', async () => {
    const button = focusedButton()
    stubClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) })
    stubExecCommand(true)

    await copyToClipboard('hello')

    expect(document.activeElement).toBe(button)
  })

  it('restores focus when execCommand returns false', async () => {
    const button = focusedButton()
    stubClipboard(undefined)
    stubExecCommand(false)

    expect(await copyToClipboard('hello')).toBe(false)
    expect(document.activeElement).toBe(button)
  })

  it('restores focus when execCommand throws', async () => {
    const button = focusedButton()
    stubClipboard(undefined)
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation(() => {
        throw new Error('execCommand disabled')
      }),
    })

    expect(await copyToClipboard('hello')).toBe(false)
    expect(document.activeElement).toBe(button)
  })

  it('restores focus without scrolling the page to it', async () => {
    const button = focusedButton()
    const focus = vi.spyOn(button, 'focus')
    stubClipboard(undefined)
    stubExecCommand(true)

    await copyToClipboard('hello')

    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
  })

  it('is a no-op when nothing was focused beforehand', async () => {
    // jsdom reports <body> as activeElement when nothing is focused, the same
    // as a browser. Focusing it back is harmless, and nothing may throw.
    expect(document.activeElement).toBe(document.body)
    stubClipboard(undefined)
    stubExecCommand(true)

    expect(await copyToClipboard('hello')).toBe(true)
    expect(document.activeElement).toBe(document.body)
    expect(document.querySelectorAll('textarea')).toHaveLength(0)
  })

  it('skips the restore when activeElement is not an element at all', async () => {
    // `document.activeElement` is nullable: a browser reports null while the
    // document is unloading. The guard covers that rather than assuming an
    // HTMLElement, and this pins the branch.
    Object.defineProperty(document, 'activeElement', { configurable: true, get: () => null })
    stubClipboard(undefined)
    stubExecCommand(true)

    try {
      expect(await copyToClipboard('hello')).toBe(true)
    } finally {
      // Drops the own property again, uncovering Document.prototype's getter.
      Reflect.deleteProperty(document, 'activeElement')
    }

    expect(document.activeElement).toBe(document.body)
    expect(document.querySelectorAll('textarea')).toHaveLength(0)
  })

  it('leaves the Clipboard API path alone — it never moves focus', async () => {
    const button = focusedButton()
    const execCommand = stubExecCommand(true)
    stubClipboard({ writeText: vi.fn().mockResolvedValue(undefined) })

    expect(await copyToClipboard('hello')).toBe(true)
    expect(execCommand).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(button)
  })
})
