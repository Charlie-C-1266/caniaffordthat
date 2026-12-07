// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi, type MockInstance } from 'vitest'
import { clearShareParams } from './urlState'

// Kept apart from urlState.test.ts, which runs without a DOM: this is the one
// helper there that touches `window.location` and `history`.

let replaceState: MockInstance<typeof window.history.replaceState>

/** Puts the page at `url` without a navigation, as opening a link would leave it. */
function openAt(url: string) {
  window.history.replaceState({}, '', url)
  replaceState.mockClear()
}

describe('clearShareParams (#414)', () => {
  beforeEach(() => {
    replaceState = vi.spyOn(window.history, 'replaceState')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.history.replaceState({}, '', '/')
  })

  it("drops a shared link's query string, leaving the bare page", () => {
    openAt('/?goalId=big&itemName=Sofa&itemPrice=1500&takeHome=2000')
    clearShareParams()
    expect(replaceState).toHaveBeenCalledExactlyOnceWith({}, '', `${window.location.origin}/`)
    expect(window.location.search).toBe('')
    expect(window.location.pathname).toBe('/')
  })

  it('leaves history alone when there is no query string to drop', () => {
    openAt('/')
    clearShareParams()
    expect(replaceState).not.toHaveBeenCalled()
  })

  it('drops the hash along with the query, as Start over always has', () => {
    openAt('/?goalId=holiday&itemPrice=3000#result')
    clearShareParams()
    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('')
  })

  it('keeps a lone hash, as there is no shared state to clear', () => {
    openAt('/#result')
    clearShareParams()
    expect(replaceState).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#result')
  })
})
