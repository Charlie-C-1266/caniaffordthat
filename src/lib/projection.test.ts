import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { CHART_MONTHS_CAP, financeProjection, savingProjection } from './projection'
import { addMonthsShort } from './calculations'

describe('projection', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 6, 15)) // 15 July 2026
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  describe('savingProjection', () => {
    it.each([
      [0.9, 0.3, 3],
      [3, 0.3, 10],
      [2450, 700 * 0.35, 10],
    ])('reads £%s at £%s a month as the goal reached in month %i, the headline month (#390)', (target, contribution, months) => {
      const p = savingProjection(target, contribution, 0, months)
      expect(p.points[months].value).toBe(target)
      expect(p.points[months - 1].value).toBeLessThan(target)
    })

    it('starts at £0 now and climbs to the target by the final month', () => {
      // £250/mo, 0% growth, reaches £1,000 in 4 months.
      const p = savingProjection(1000, 250, 0, 4)
      expect(p.kind).toBe('save')
      expect(p.points).toHaveLength(5) // month 0..4 inclusive
      expect(p.points[0]).toMatchObject({ month: 0, value: 0 })
      expect(p.points.map((pt) => pt.value)).toEqual([0, 250, 500, 750, 1000])
      expect(p.points.at(-1)?.value).toBe(p.target)
    })

    it('caps the balance at the target rather than overshooting', () => {
      // £300/mo would pass £1,000 at month 4 (£1,200); value is held at the target.
      const p = savingProjection(1000, 300, 0, 4)
      expect(p.points.at(-1)?.value).toBe(1000)
    })

    it('truncates and flags overflow past the chart cap', () => {
      const p = savingProjection(100000, 100, 0, 400)
      expect(p.points).toHaveLength(CHART_MONTHS_CAP + 1) // month 0 + the capped horizon
      expect(p.hasOverflow).toBe(true)
      expect(p.endLabel).toMatch(/\+$/)
    })

    it('dates each point from the current month', () => {
      const p = savingProjection(1000, 500, 0, 2)
      expect(p.points[0].dateLabel).toBe('July 2026')
      expect(p.points[1].dateLabel).toBe('August 2026')
      expect(p.points[2].dateLabel).toBe('September 2026')
    })

    it('gives each point the abbreviated date the projection table shows (#397)', () => {
      const p = savingProjection(1000, 500, 0, 2)
      expect(p.points.map((point) => point.shortDateLabel)).toEqual(['Jul 2026', 'Aug 2026', addMonthsShort(2)])
      // A finance projection's points carry it too.
      expect(financeProjection(1000, 500, 0, 2).points[1].shortDateLabel).toBe('Aug 2026')
    })

    // The `|| 1` floor is unreachable from derive.ts/vehicle.ts (both already
    // floor `months` at 1 — see the comment at the guard), so it's pinned down
    // by calling in directly rather than via a "realistic" scenario.
    it('falls back to a single charted month rather than an empty series when months is 0', () => {
      const p = savingProjection(1000, 250, 0, 0)
      expect(p.points).toHaveLength(2) // month 0 + the one fallback month
      expect(p.points[1]).toMatchObject({ month: 1, value: 250 })
      expect(p.points.every((pt) => Number.isFinite(pt.value))).toBe(true)
      expect(p.months).toBe(0)
      expect(p.hasOverflow).toBe(false)
    })
  })

  describe('financeProjection', () => {
    it('climbs the amount repaid from £0 to the full principal by term end', () => {
      // £100/mo, 0% APR fully repays £1,200 over 12 months.
      const p = financeProjection(1200, 100, 0, 12)
      expect(p.kind).toBe('finance')
      expect(p.target).toBe(1200)
      expect(p.points[0]).toMatchObject({ month: 0, value: 0 })
      expect(p.points.at(-1)?.value).toBe(1200)
      expect(p.points.at(-1)?.value).toBe(p.target)
    })

    it('tops out below the principal when a payment leaves a balloon owed (PCP)', () => {
      // £500/mo repays only £12,000 of a £20,000 balance over 24 months — the
      // rest is the balloon, so the repaid series tops out at 60% of the target.
      const p = financeProjection(20000, 500, 0, 24)
      expect(p.points.at(-1)?.value).toBe(12000)
      expect((p.points.at(-1)?.value ?? 0) / p.target).toBeCloseTo(0.6, 6)
    })

    it('falls back to a single charted month rather than an empty series when months is 0', () => {
      const p = financeProjection(1200, 100, 0, 0)
      expect(p.points).toHaveLength(2) // month 0 + the one fallback month
      expect(p.points[1]).toMatchObject({ month: 1, value: 100 })
      expect(p.points.every((pt) => Number.isFinite(pt.value))).toBe(true)
      expect(p.months).toBe(0)
      expect(p.hasOverflow).toBe(false)
    })
  })
})
