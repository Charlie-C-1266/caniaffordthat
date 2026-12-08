import { describe, it, expect } from 'vitest'
import {
  EXPENSIVE_CAR_PRICE_THRESHOLD,
  EXPENSIVE_CAR_SUPPLEMENT_ANNUAL,
  MAINTENANCE_PRESETS,
  TERM_RANGES,
  UK_AVERAGE_ANNUAL_MILES,
  deriveVehicleResult,
  estimateBalloon,
  expensiveCarSupplementApplies,
  financeRowLabel,
  fuelCostPerMonth,
  mileageFactor,
  pcpPayment,
  retentionAt,
  vehicleAgeAskedOnPurchase,
  vehicleRunningCosts,
} from './vehicle'
import { paymentForFinance } from './calculations'
import { DEFAULT_STATE } from '../state/defaults'
import type { CalculatorState } from '../state/types'

/** The balloon estimate for a £10k car of this age, as a share of its price. */
const shareOfPrice = (ageYears: number) =>
  estimateBalloon({ price: 10000, ageYears, currentMileage: 0, termMonths: 36, annualMiles: 8000 }) / 10000

/** A car-flow state with all running costs zeroed, so finance-side tests see clean numbers. */
function makeCarState(overrides: Partial<CalculatorState>): CalculatorState {
  return {
    ...DEFAULT_STATE,
    goalId: 'car',
    mode: 'monthly',
    itemPrice: '12000',
    takeHome: '2000',
    savings: '0',
    annualMiles: '0',
    mpg: '0',
    fuelPencePerLitre: '0',
    maintenanceMonthly: '0',
    insuranceAnnual: '0',
    taxAnnual: '0',
    growth: 0,
    ...overrides,
  }
}

describe('retentionAt (the generic depreciation curve)', () => {
  it('anchors at 100% new, ~75% after year one and ~50% after three years', () => {
    expect(retentionAt(0)).toBe(1)
    expect(retentionAt(1)).toBeCloseTo(0.75, 5)
    // The widely quoted "a car loses around half its value in three years".
    expect(retentionAt(3)).toBeCloseTo(0.504, 3)
  })

  it('interpolates within the first year rather than cliff-dropping', () => {
    expect(retentionAt(0.5)).toBeCloseTo(0.875, 5)
  })

  it('strictly decreases with age and never goes negative', () => {
    for (let age = 0; age < 20; age++) {
      expect(retentionAt(age + 1)).toBeLessThan(retentionAt(age))
      expect(retentionAt(age + 1)).toBeGreaterThan(0)
    }
  })
})

describe('mileageFactor', () => {
  it('is neutral at average mileage, lower above it, higher below it', () => {
    expect(mileageFactor(0)).toBe(1)
    expect(mileageFactor(10000)).toBeCloseTo(0.96, 5)
    expect(mileageFactor(-10000)).toBeCloseTo(1.04, 5)
  })

  it('clamps extreme odometer readings so miles alone cannot wreck the estimate', () => {
    expect(mileageFactor(200000)).toBe(0.75)
    expect(mileageFactor(-100000)).toBe(1.15)
  })
})

describe('estimateBalloon', () => {
  const newCar = { price: 20000, ageYears: 0, currentMileage: 0, termMonths: 36, annualMiles: 8000 }

  it('projects a brand-new car at average mileage along the curve with the lender margin', () => {
    // 3-year retention 0.5043 x £20,000 x 0.9 margin = £9,077.
    expect(estimateBalloon(newCar)).toBe(9077)
  })

  it('treats a blank odometer as average-for-age (the ratio cancels the mileage adjustment)', () => {
    const used = { price: 10000, ageYears: 3, termMonths: 36, annualMiles: 8000 }
    expect(estimateBalloon({ ...used, currentMileage: 0 })).toBe(estimateBalloon({ ...used, currentMileage: 3 * UK_AVERAGE_ANNUAL_MILES }))
  })

  it('falls back to the UK average when the annual mileage is unknown', () => {
    expect(estimateBalloon({ ...newCar, annualMiles: 0 })).toBe(estimateBalloon({ ...newCar, annualMiles: UK_AVERAGE_ANNUAL_MILES }))
  })

  it('estimates less for a car that will rack up more miles', () => {
    expect(estimateBalloon({ ...newCar, annualMiles: 20000 })).toBeLessThan(estimateBalloon(newCar))
  })

  it('has a brand-new car keep less of its price over the term than a used one (it sheds the steep first-year drop)', () => {
    expect(shareOfPrice(0)).toBeLessThan(shareOfPrice(1))
    // Past year one the curve decays geometrically, so the share is steady.
    expect(shareOfPrice(5)).toBeCloseTo(shareOfPrice(1), 2)
  })

  it('never exceeds the price or drops below zero, and is zero without a price or term', () => {
    expect(estimateBalloon({ ...newCar, termMonths: 1 })).toBeLessThanOrEqual(20000)
    expect(
      estimateBalloon({ price: 500, ageYears: 15, currentMileage: 200000, termMonths: 48, annualMiles: 30000 }),
    ).toBeGreaterThanOrEqual(0)
    expect(estimateBalloon({ ...newCar, price: 0 })).toBe(0)
    expect(estimateBalloon({ ...newCar, termMonths: 0 })).toBe(0)
  })
})

describe('pcpPayment', () => {
  it('at 0% APR splits the depreciation gap evenly across the term', () => {
    expect(pcpPayment(10000, 4000, 36, 0)).toBeCloseTo((10000 - 4000) / 36, 6)
  })

  it('equals the standard loan payment when there is no balloon', () => {
    expect(pcpPayment(15000, 0, 48, 9.9)).toBeCloseTo(paymentForFinance(15000, 48, 9.9), 6)
  })

  it('leaves exactly the balloon outstanding after the final payment', () => {
    const principal = 20000
    const balloon = 8000
    const n = 48
    const apr = 9.9
    const payment = pcpPayment(principal, balloon, n, apr)
    const i = apr / 100 / 12
    let balance = principal
    for (let m = 0; m < n; m++) balance = balance * (1 + i) - payment
    expect(balance).toBeCloseTo(balloon, 4)
  })

  it('charges interest on the balloon too, so a PCP always costs more in interest than the same-size HP', () => {
    const pcpTotal = pcpPayment(20000, 8000, 48, 9.9) * 48 + 8000
    const hpTotal = paymentForFinance(20000, 48, 9.9) * 48
    expect(pcpTotal).toBeGreaterThan(hpTotal)
  })

  it('clamps a balloon above the principal and floors nonsense inputs', () => {
    expect(pcpPayment(10000, 99999, 36, 0)).toBe(0) // balloon capped at principal -> nothing left to repay
    expect(pcpPayment(0, 5000, 36, 9.9)).toBe(0)
    expect(pcpPayment(10000, -500, 36, 0)).toBeCloseTo(10000 / 36, 6) // negative balloon treated as none
  })
})

describe('fuelCostPerMonth', () => {
  it('converts miles, mpg and pence per litre into a monthly cost', () => {
    // 8,000 mi/yr at 40mpg = 16.67 gal/mo = 75.8 litres; at 140p -> ~£106.
    expect(fuelCostPerMonth(8000, 40, 140)).toBeCloseTo(106.08, 2)
  })

  it('scales linearly with mileage and price, inversely with mpg', () => {
    const base = fuelCostPerMonth(8000, 40, 140)
    expect(fuelCostPerMonth(16000, 40, 140)).toBeCloseTo(base * 2, 6)
    expect(fuelCostPerMonth(8000, 80, 140)).toBeCloseTo(base / 2, 6)
    expect(fuelCostPerMonth(8000, 40, 70)).toBeCloseTo(base / 2, 6)
  })

  it('returns 0 while any input is missing rather than dividing by zero', () => {
    expect(fuelCostPerMonth(0, 40, 140)).toBe(0)
    expect(fuelCostPerMonth(8000, 0, 140)).toBe(0)
    expect(fuelCostPerMonth(8000, 40, 0)).toBe(0)
  })
})

describe('expensiveCarSupplementApplies', () => {
  it('applies only to brand-new cars priced over the £40k threshold', () => {
    expect(expensiveCarSupplementApplies(45000, 0)).toBe(true)
    expect(expensiveCarSupplementApplies(EXPENSIVE_CAR_PRICE_THRESHOLD, 0)).toBe(false) // "over", not "at"
    expect(expensiveCarSupplementApplies(45000, 1)).toBe(false)
    expect(expensiveCarSupplementApplies(39999, 0)).toBe(false)
  })
})

describe('vehicleRunningCosts', () => {
  it('itemises fuel, maintenance, insurance and tax into a monthly total', () => {
    const costs = vehicleRunningCosts(
      makeCarState({
        annualMiles: '8000',
        mpg: '40',
        fuelPencePerLitre: '140',
        maintenanceMonthly: '60',
        insuranceAnnual: '600',
        taxAnnual: '195',
      }),
    )
    expect(costs.fuel).toBeCloseTo(106.08, 2)
    expect(costs.maintenance).toBe(60)
    expect(costs.insurance).toBe(50)
    expect(costs.tax).toBeCloseTo(195 / 12, 6)
    expect(costs.supplementMonthly).toBe(0)
    expect(costs.total).toBeCloseTo(106.08 + 60 + 50 + 16.25, 2)
  })

  it('adds the over-£40k supplement to tax for a brand-new expensive car', () => {
    const costs = vehicleRunningCosts(makeCarState({ itemPrice: '45000', vehicleAge: 0, taxAnnual: '195' }))
    expect(costs.supplementMonthly).toBeCloseTo(EXPENSIVE_CAR_SUPPLEMENT_ANNUAL / 12, 6)
    expect(costs.tax).toBeCloseTo((195 + EXPENSIVE_CAR_SUPPLEMENT_ANNUAL) / 12, 6)
  })
})

/** A £10,000 cash car with a deposit / part-exchange that covers it, and £60 a month to run. */
const coveredOutright = (overrides: Partial<CalculatorState> = {}) =>
  deriveVehicleResult(
    makeCarState({ vehicleMethod: 'cash', itemPrice: '10000', savings: '10000', maintenanceMonthly: '60', ...overrides }),
  )!

/** A displayed £ figure in whole pence, so displayed figures can be added up exactly. */
const pence = (figure: string) => Math.round(Number(figure.replace(/[£,]/g, '')) * 100)

/** A £10,000 car on finance at 7% APR over 36 months, with £183 a month to run as in the issue. */
const coveredOnFinance = (overrides: Partial<CalculatorState>) =>
  deriveVehicleResult(
    makeCarState({ itemPrice: '10000', term: 36, growth: 7, maintenanceMonthly: '183', balloonAmount: '4000', ...overrides }),
  )!

/** A PCP at 7% over 36 months on a £20,000 car, with the final payment estimated from the curve. */
const pcpWithEstimate = (overrides: Partial<CalculatorState>) =>
  deriveVehicleResult(
    makeCarState({ vehicleMethod: 'pcp', balloonMode: 'estimate', itemPrice: '20000', term: 36, growth: 7, ...overrides }),
  )!

/** The plain (uncapped) balloon-estimate note for a given displayed figure. */
const estimateNote = (figure: string) =>
  `The ${figure} final payment is our estimate from a generic depreciation curve (cars typically lose around a quarter of their value in year one, then 15–20% a year), not a quote — your lender's guaranteed figure (GMFV) will differ.`

describe('deriveVehicleResult', () => {
  it('returns null until both the price and take-home pay are filled in', () => {
    expect(deriveVehicleResult(makeCarState({ itemPrice: '' }))).toBeNull()
    expect(deriveVehicleResult(makeCarState({ takeHome: '' }))).toBeNull()
    expect(deriveVehicleResult(makeCarState({ itemPrice: '0' }))).toBeNull()
  })

  describe('cash', () => {
    it('has no finance payment — the verdict is about running costs, and the price is due upfront', () => {
      const result = deriveVehicleResult(
        makeCarState({
          vehicleMethod: 'cash',
          itemPrice: '10000',
          savings: '2000',
          maintenanceMonthly: '60',
        }),
      )!
      expect(result.financeMonthly).toBe(0)
      expect(result.upfront).toBe(8000)
      expect(result.totalPayable).toBe(10000)
      expect(result.interestPaid).toBe(0)
      expect(result.balloon).toBeNull()
      expect(result.totalMonthly).toBe(60)
      expect(result.isAffordable).toBe(true)
      expect(result.projection).toBeNull() // cash has no finance balance to project
      expect(result.notes.join(' ')).toMatch(/emergency cushion/i)
    })
  })

  describe('when savings cover the price (#343)', () => {
    it('still quotes the running costs, not the standard flow\'s "already covered" copy', () => {
      // Savings buy the car outright, but tax, insurance and upkeep remain, so
      // the vehicle result keeps a monthly figure and never says it is free.
      const result = deriveVehicleResult(
        makeCarState({ vehicleMethod: 'cash', itemPrice: '10000', savings: '12000', maintenanceMonthly: '60' }),
      )!
      expect(result.upfront).toBe(0)
      expect(result.totalMonthly).toBe(60)
      expect(result.headline).toBe('£60/mo')
      expect(result.headline).not.toBe('You can afford it now')
      expect(result.subheadline).not.toMatch(/already saved/)
    })
  })

  describe('cash, when the deposit / part-exchange covers the whole price (#353)', () => {
    // `deposit` is clamped to the price, so `upfront` (= price - deposit) is
    // £0. The copy still treated it as a payment: "£0 upfront after your
    // £10,000 deposit" and "Paying £0 upfront is the cheapest way to buy".
    it.each([
      ['equal to the price', '10000'],
      ['above the price', '15000'],
    ])('names no £0 payment with savings %s', (_label, savings) => {
      const result = coveredOutright({ savings })
      const copy = [result.subheadline, result.verdictText, result.verdictSub, ...result.notes].join(' ')

      expect(result.upfront).toBe(0)
      expect(copy).not.toContain('£0 upfront')
      expect(copy).not.toContain('Paying £0')
      expect(copy).not.toContain("That's £0 on the day")
      expect(copy).not.toMatch(/NaN|Infinity|£-/)
    })

    it.each([
      ['equal to the price', '10000'],
      ['above the price', '15000'],
    ])('says the deposit covers the price instead, with savings %s', (_label, savings) => {
      const result = coveredOutright({ savings })
      // The capped deposit is quoted, not the raw savings figure.
      expect(result.subheadline).toBe(
        "Your £10,000 deposit / part-exchange covers the whole price, so there's nothing left to pay upfront. Then £60/month to run (fuel, maintenance, insurance and tax).",
      )
      expect(result.notes).toContain(
        "Your savings cover the car outright — just make sure what's left still leaves you an emergency cushion.",
      )
      // The cushion warning is the point of that note, so it must survive.
      expect(result.notes.join(' ')).toMatch(/emergency cushion/i)
    })

    it("keeps today's copy when the deposit is £1 below the price", () => {
      const result = coveredOutright({ savings: '9999' })
      expect(result.upfront).toBe(1)
      expect(result.subheadline).toBe(
        '£1 upfront after your £9,999 deposit / part-exchange, then £60/month to run (fuel, maintenance, insurance and tax).',
      )
      expect(result.notes).toContain(
        'Paying £1 upfront is the cheapest way to buy — just make sure it still leaves you an emergency cushion.',
      )
    })

    it("keeps today's copy with no savings at all", () => {
      const result = coveredOutright({ savings: '0' })
      expect(result.upfront).toBe(10000)
      expect(result.subheadline).toBe('£10,000 upfront, then £60/month to run (fuel, maintenance, insurance and tax).')
      expect(result.notes).toContain(
        'Paying £10,000 upfront is the cheapest way to buy — just make sure it still leaves you an emergency cushion.',
      )
    })

    it('still judges running costs against spare cash, so a covered car can still be a No', () => {
      // £2,000 take-home less £1,900 housing leaves £100 spare; £600/month to
      // run is well past it. The car being paid for changes none of that.
      const result = coveredOutright({ savings: '15000', housing: '1900', maintenanceMonthly: '600' })
      expect(result.upfront).toBe(0)
      expect(result.spareCash).toBe(100)
      expect(result.totalMonthly).toBe(600)
      expect(result.isAffordable).toBe(false)
      expect(result.verdictText).toBe("No — that's a stretch.")
      expect(result.verdictSub).toMatch(/more than your spare cash/i)
    })

    it('keeps the wording with a price in pence, quoting the deposit to the penny (#373)', () => {
      const result = coveredOutright({ itemPrice: '10000.40', savings: '10000.40' })
      expect(result.upfront).toBe(0)
      expect(result.subheadline).toBe(
        "Your £10,000.40 deposit / part-exchange covers the whole price, so there's nothing left to pay upfront. Then £60/month to run (fuel, maintenance, insurance and tax).",
      )
      expect(result.notes).toContain(
        "Your savings cover the car outright — just make sure what's left still leaves you an emergency cushion.",
      )
    })
  })

  describe('cash, with pence left to pay (#373)', () => {
    // `fmt` rounds to whole pounds, so under 50p left read as "£0 upfront" —
    // the #353 copy back again — and 50p read as £1 beside a deposit rounded
    // up to the full price. The pence are shown now, and the two add up.
    it.each([
      ['1p', '9999.99', '£0.01', '£9,999.99'],
      ['40p', '9999.60', '£0.40', '£9,999.60'],
      ['49p', '9999.51', '£0.49', '£9,999.51'],
      ['50p', '9999.50', '£0.50', '£9,999.50'],
      ['99p', '9999.01', '£0.99', '£9,999.01'],
      ['£1.50', '9998.50', '£1.50', '£9,998.50'],
    ])('shows %s left exactly, after the exact deposit', (_label, savings, left, deposit) => {
      const result = coveredOutright({ savings })
      const copy = [result.subheadline, ...result.notes].join(' ')

      expect(result.subheadline).toBe(
        `${left} upfront after your ${deposit} deposit / part-exchange, then £60/month to run (fuel, maintenance, insurance and tax).`,
      )
      expect(result.notes).toContain(
        `Paying ${left} upfront is the cheapest way to buy — just make sure it still leaves you an emergency cushion.`,
      )
      expect(copy).not.toContain('£0 upfront')
      expect(copy).not.toContain('Paying £0 ')
      // With pence still owed, the deposit doesn't cover the price.
      expect(copy).not.toMatch(/covers the whole price|cover the car outright/)
      // Deposit plus what's left is the price, to the penny.
      expect(pence(deposit) + pence(left)).toBe(1_000_000)
    })

    it('shows the pence on a car priced under 50p with no deposit', () => {
      const result = coveredOutright({ itemPrice: '0.40', savings: '0' })
      expect(result.subheadline).toBe('£0.40 upfront, then £60/month to run (fuel, maintenance, insurance and tax).')
      expect(result.notes).toContain(
        'Paying £0.40 upfront is the cheapest way to buy — just make sure it still leaves you an emergency cushion.',
      )
    })

    it('changes no figure or verdict, only how the copy prints them', () => {
      const result = coveredOutright({ savings: '9999.60' })
      expect(result.deposit).toBe(9999.6)
      expect(result.upfront).toBeCloseTo(0.4, 9)
      expect(result.totalPayable).toBe(10000)
      expect(result.totalMonthly).toBe(60)
      expect(result.headline).toBe('£60/mo')
      expect(result.verdictText).toBe("Yes — it's within reach.")
    })
  })

  describe('finance, when the deposit / part-exchange covers the whole price (#350)', () => {
    // `deposit` is clamped to the price, so nothing is borrowed. The copy
    // still described a deal: "£0/month on hire purchase over 36 months", a
    // £0 final payment and "we've capped it at £0".

    const methods = [
      ['PCP with a quoted final payment', { vehicleMethod: 'pcp', balloonMode: 'known' }],
      ['PCP with an estimated final payment', { vehicleMethod: 'pcp', balloonMode: 'estimate' }],
      ['hire purchase', { vehicleMethod: 'hp' }],
      ['a personal loan', { vehicleMethod: 'loan' }],
    ] as const

    describe.each(methods)('on %s', (_label, method) => {
      it.each([
        ['equal to the price', '10000'],
        ['above the price', '15000'],
      ])('says the deposit covers it, with no agreement figures, with savings %s', (_savingsLabel, savings) => {
        const result = coveredOnFinance({ ...method, savings })
        const copy = [result.subheadline, ...result.notes].join(' ')

        expect(result.subheadline).toBe(
          "Your £10,000 deposit / part-exchange covers the whole price, so there's nothing to finance. Then £183/month to run (fuel, maintenance, insurance and tax).",
        )
        expect(copy).not.toContain('£0/month on')
        expect(copy).not.toMatch(/capped it at|final payment/)
        expect(result.notes).toEqual([])
        expect(result.principal).toBe(0)
        expect(result.financeMonthly).toBe(0)
        expect(result.balloon).toBeNull() // no £0 final-payment row
        expect(result.balloonIsEstimate).toBe(false)
        expect(result.interestPaid).toBe(0)
        expect(result.totalMonthly).toBe(183)
        // Nothing borrowed, so there's no balance to chart.
        expect(result.projection).toBeNull()
      })
    })

    it.each(methods)("keeps today's finance copy on %s when the deposit is £1 below the price", (_label, method) => {
      const result = coveredOnFinance({ ...method, savings: '9999' })
      expect(result.principal).toBe(1)
      expect(result.subheadline).toMatch(
        /^£\d+\/month on (PCP|hire purchase|a personal loan) over 36 months at 7% APR, plus £183\/month to run/,
      )
      expect(result.subheadline).not.toContain('covers the whole price')
      expect(result.projection).not.toBeNull()
    })

    it('still judges running costs against spare cash, so nothing financed can still be a No', () => {
      // £2,000 take-home less £1,900 housing leaves £100 spare; £183/month to
      // run is past it.
      const result = coveredOnFinance({ vehicleMethod: 'hp', savings: '15000', housing: '1900' })
      expect(result.principal).toBe(0)
      expect(result.spareCash).toBe(100)
      expect(result.totalMonthly).toBe(183)
      expect(result.isAffordable).toBe(false)
      expect(result.verdictText).toBe("No — that's a stretch.")
    })

    it('quotes a deposit in pence to the penny', () => {
      const result = coveredOnFinance({ vehicleMethod: 'loan', itemPrice: '10000.40', savings: '10000.40' })
      expect(result.subheadline).toMatch(
        /^Your £10,000\.40 deposit \/ part-exchange covers the whole price, so there's nothing to finance\./,
      )
    })

    it('leaves cash unchanged', () => {
      expect(coveredOnFinance({ vehicleMethod: 'cash', savings: '15000' }).subheadline).toBe(
        "Your £10,000 deposit / part-exchange covers the whole price, so there's nothing left to pay upfront. Then £183/month to run (fuel, maintenance, insurance and tax).",
      )
    })
  })

  describe('hire purchase and personal loan', () => {
    it('amortises the balance after the deposit over the term', () => {
      const result = deriveVehicleResult(makeCarState({ vehicleMethod: 'hp', itemPrice: '12000', savings: '0', term: 48, growth: 0 }))!
      expect(result.financeMonthly).toBeCloseTo(250, 6)
      expect(result.totalMonthly).toBeCloseTo(250, 6)
      expect(result.totalPayable).toBeCloseTo(12000, 6)
      expect(result.interestPaid).toBeCloseTo(0, 6)
      expect(result.balloon).toBeNull()
      expect(result.verdictText).toBe("Yes — it's within reach.")
    })

    it('treats a loan the same mathematically, with ownership-from-day-one copy', () => {
      const hp = deriveVehicleResult(makeCarState({ vehicleMethod: 'hp', term: 48, growth: 9.9 }))!
      const loan = deriveVehicleResult(makeCarState({ vehicleMethod: 'loan', term: 48, growth: 9.9 }))!
      expect(loan.financeMonthly).toBeCloseTo(hp.financeMonthly, 6)
      expect(loan.subheadline).toMatch(/own the car from day one/i)
      expect(hp.subheadline).toMatch(/yours after the final payment/i)
    })
  })

  describe('PCP', () => {
    it('uses the quoted balloon when known, and only the gap is repaid monthly', () => {
      const result = deriveVehicleResult(
        makeCarState({
          vehicleMethod: 'pcp',
          balloonMode: 'known',
          balloonAmount: '8000',
          itemPrice: '22000',
          savings: '2000',
          term: 48,
          growth: 0,
        }),
      )!
      expect(result.principal).toBe(20000)
      expect(result.balloon).toBe(8000)
      expect(result.balloonIsEstimate).toBe(false)
      expect(result.financeMonthly).toBeCloseTo((20000 - 8000) / 48, 6)
      // Keep-the-car figure: deposit + payments + balloon.
      expect(result.totalPayable).toBeCloseTo(22000, 6)
      expect(result.subheadline).toMatch(/final payment/i)
    })

    it('estimates the balloon from age and mileage when unknown, and says so in the notes', () => {
      const result = deriveVehicleResult(
        makeCarState({
          vehicleMethod: 'pcp',
          balloonMode: 'estimate',
          itemPrice: '20000',
          vehicleAge: 0,
          vehicleMileage: '0',
          annualMiles: '8000',
          term: 36,
          growth: 0,
        }),
      )!
      expect(result.balloonIsEstimate).toBe(true)
      expect(result.balloon).toBe(9077) // the estimateBalloon anchor case
      expect(result.notes.join(' ')).toMatch(/depreciation curve/i)
      expect(result.notes.join(' ')).toMatch(/GMFV/)
    })

    it('drops the keep-the-car sentence when a "known" balloon is left blank, instead of promising a £0 final payment', () => {
      const result = deriveVehicleResult(
        makeCarState({ vehicleMethod: 'pcp', balloonMode: 'known', balloonAmount: '', term: 48, growth: 0 }),
      )!
      expect(result.balloon).toBe(0)
      expect(result.subheadline).not.toMatch(/final payment/i)
    })

    it('caps a balloon above the amount financed and flags the cap', () => {
      const result = deriveVehicleResult(
        makeCarState({
          vehicleMethod: 'pcp',
          balloonMode: 'known',
          balloonAmount: '9000',
          itemPrice: '10000',
          savings: '4000',
          term: 36,
          growth: 0,
        }),
      )!
      expect(result.balloon).toBe(6000) // clamped to the £6,000 financed
      expect(result.financeMonthly).toBe(0)
      expect(result.notes.join(' ')).toMatch(/capped it at £6,000/)
    })

    describe('notes on the final payment (#383)', () => {
      // A capped estimate used to get two notes: "can't exceed the amount
      // financed — we've capped it at £5,000" (though nothing was typed), and
      // "The £5,000 final payment is our estimate" (the curve said £9,925).

      it('gives the estimate note alone when the estimate is below the amount financed', () => {
        const result = pcpWithEstimate({ savings: '0', vehicleAge: 0 })
        expect(result.balloon).toBe(9077)
        expect(result.notes).toEqual([estimateNote('£9,077')])
      })

      it('gives the estimate note alone, uncapped, when the estimate equals the amount financed', () => {
        const result = pcpWithEstimate({ savings: String(20000 - 9077), vehicleAge: 0 })
        expect(result.principal).toBe(9077)
        expect(result.balloon).toBe(9077)
        expect(result.notes).toEqual([estimateNote('£9,077')])
      })

      it('merges a capped estimate into one note giving both the curve figure and the cap', () => {
        // The issue's repro: a 3-year-old £20,000 car, £15,000 down.
        const result = pcpWithEstimate({ savings: '15000', vehicleAge: 3 })
        expect(result.balloon).toBe(5000)
        expect(result.notes).toEqual([
          "Our depreciation-curve estimate of the final payment is £9,925, more than the £5,000 you're financing, so we've capped it at £5,000. The curve is generic (cars typically lose around a quarter of their value in year one, then 15–20% a year) and this isn't a quote — your lender's guaranteed figure (GMFV) will differ.",
        ])
        expect(result.notes.join(' ')).not.toMatch(/The £5,000 final payment is our estimate|can't exceed/)
      })

      it('keeps the cap note alone for a typed final payment above the amount financed', () => {
        const result = deriveVehicleResult(
          makeCarState({
            vehicleMethod: 'pcp',
            balloonMode: 'known',
            balloonAmount: '9000',
            itemPrice: '10000',
            savings: '4000',
            term: 36,
          }),
        )!
        expect(result.notes).toEqual(["A final payment can't exceed the amount financed — we've capped it at £6,000."])
      })

      it.each([
        ['zero', '0'],
        ['negative', '-500'],
      ])('gives no final-payment note, and no final-payment sentence, for a %s typed amount', (_label, balloonAmount) => {
        const result = deriveVehicleResult(makeCarState({ vehicleMethod: 'pcp', balloonMode: 'known', balloonAmount, term: 36 }))!
        expect(result.balloon).toBe(0)
        expect(result.notes).toEqual([])
        expect(result.subheadline).not.toMatch(/final payment/i)
      })
    })

    it('charts the balance descending to the balloon — the repaid series tops out below the target', () => {
      const result = deriveVehicleResult(
        makeCarState({
          vehicleMethod: 'pcp',
          balloonMode: 'known',
          balloonAmount: '8000',
          itemPrice: '22000',
          savings: '2000',
          term: 24,
          growth: 0,
        }),
      )!
      expect(result.projection?.points).toHaveLength(25) // month 0 + 24 months
      expect(result.projection?.hasOverflow).toBe(false)
      // £500/mo repays £12,000 of the £20,000 financed: the series tops out at 60%.
      expect(result.projection?.points.at(-1)?.value).toBe(12000)
      expect(result.projection?.target).toBe(20000)
    })

    it('fully repays an HP chart by the end of the term, capping long terms at 24 charted months', () => {
      const result = deriveVehicleResult(makeCarState({ vehicleMethod: 'hp', term: 48, growth: 0 }))!
      expect(result.projection?.points).toHaveLength(25) // month 0 + the 24-month cap
      expect(result.projection?.hasOverflow).toBe(true)
      expect(result.projection?.endLabel).toMatch(/\+$/)
      const shortTerm = deriveVehicleResult(makeCarState({ vehicleMethod: 'hp', term: 24, growth: 0 }))!
      expect(shortTerm.projection?.points.at(-1)?.value).toBeCloseTo(shortTerm.projection?.target ?? 0, 6)
    })
  })

  describe('verdict', () => {
    it('judges the total monthly cost (finance + running) against spare cash', () => {
      const result = deriveVehicleResult(
        makeCarState({
          vehicleMethod: 'hp',
          itemPrice: '12000',
          term: 48,
          growth: 0, // £250/mo
          takeHome: '2000',
          housing: '1500', // spare cash £500
          maintenanceMonthly: '60',
          insuranceAnnual: '600', // +£50
          taxAnnual: '0',
        }),
      )!
      expect(result.totalMonthly).toBeCloseTo(360, 6)
      expect(result.isAffordable).toBe(true)
      // 360/500 = 72% of spare cash -> the "tight" band.
      expect(result.verdictSub).toMatch(/tight/i)
      // Reverse mode: the take-home the car needs is essentials + its total
      // monthly cost (£1,500 housing + £360).
      expect(result.requiredTakeHomeMonthly).toBeCloseTo(1860, 6)
    })

    it('never reads a sub-50p shortfall as £0 (#335)', () => {
      // The vehicle flow shares commitmentFitSub, so the same rounding bug
      // reached it: £500.20 spare cash against £500.25/month to run is a 5p
      // gap that used to read "£0 more than your spare cash" beside a "No".
      const result = deriveVehicleResult(
        makeCarState({
          vehicleMethod: 'cash',
          itemPrice: '10000',
          takeHome: '1000.20',
          housing: '500',
          maintenanceMonthly: '500.25',
        }),
      )!
      expect(result.spareCash).toBeCloseTo(500.2, 6)
      expect(result.isAffordable).toBe(false)
      expect(result.verdictText).toBe("No — that's a stretch.")
      expect(result.verdictSub).toBe('£500/month is £1 more than your spare cash.')
      expect(result.verdictSub).not.toContain('£0 more')
    })

    it('says no when the total monthly cost exceeds spare cash', () => {
      const result = deriveVehicleResult(
        makeCarState({
          vehicleMethod: 'hp',
          itemPrice: '30000',
          term: 36,
          growth: 0, // £833/mo
          takeHome: '2000',
          housing: '1500', // spare cash £500
        }),
      )!
      expect(result.isAffordable).toBe(false)
      expect(result.verdictText).toBe("No — that's a stretch.")
      expect(result.verdictSub).toMatch(/more than your spare cash/i)
    })

    it('flags the over-£40k supplement in the notes when it applies', () => {
      const result = deriveVehicleResult(makeCarState({ vehicleMethod: 'cash', itemPrice: '45000', vehicleAge: 0, taxAnnual: '195' }))!
      expect(result.supplementApplies).toBe(true)
      expect(result.notes.join(' ')).toContain(`£${EXPENSIVE_CAR_SUPPLEMENT_ANNUAL}/year supplement`)
    })
  })
})

describe('vehicleAgeAskedOnPurchase', () => {
  it('is true only for the PCP balloon-estimate path — the one place the purchase step needs the age', () => {
    expect(vehicleAgeAskedOnPurchase({ vehicleMethod: 'pcp', balloonMode: 'estimate' })).toBe(true)
    expect(vehicleAgeAskedOnPurchase({ vehicleMethod: 'pcp', balloonMode: 'known' })).toBe(false)
    expect(vehicleAgeAskedOnPurchase({ vehicleMethod: 'cash', balloonMode: 'estimate' })).toBe(false)
    expect(vehicleAgeAskedOnPurchase({ vehicleMethod: 'hp', balloonMode: 'estimate' })).toBe(false)
    expect(vehicleAgeAskedOnPurchase({ vehicleMethod: 'loan', balloonMode: 'estimate' })).toBe(false)
  })
})

describe('config sanity', () => {
  it('offers three ascending maintenance presets', () => {
    expect(MAINTENANCE_PRESETS.map((p) => p.id)).toEqual(['budget', 'average', 'premium'])
    expect(MAINTENANCE_PRESETS[0].monthly).toBeLessThan(MAINTENANCE_PRESETS[1].monthly)
    expect(MAINTENANCE_PRESETS[1].monthly).toBeLessThan(MAINTENANCE_PRESETS[2].monthly)
  })

  it('bounds every finance term range sensibly', () => {
    for (const { min, max } of Object.values(TERM_RANGES)) {
      expect(min).toBeGreaterThanOrEqual(12)
      expect(max).toBeGreaterThan(min)
    }
    expect(TERM_RANGES.pcp.max).toBeLessThanOrEqual(TERM_RANGES.hp.max)
  })

  it('labels the finance breakdown row per method', () => {
    expect(financeRowLabel('pcp')).toBe('PCP payment')
    expect(financeRowLabel('hp')).toBe('Hire purchase payment')
    expect(financeRowLabel('loan')).toBe('Personal loan payment')
    expect(financeRowLabel('cash')).toBe('Finance')
  })
})

// #443: the car's "Close the gap" figure is its total monthly cost less spare
// cash, the same figure the verdict names, to the penny.

/** HP on £12,000 over 12 months at 0%: £1,000 a month, plus £60 maintenance. */
const hp = (overrides: Partial<CalculatorState> = {}) =>
  makeCarState({ vehicleMethod: 'hp', term: 12, maintenanceMonthly: '60', housing: '900', ...overrides })

describe('deriveVehicleResult — the gap to close (#443)', () => {
  it('is the total monthly cost less spare cash, the figure the verdict names', () => {
    // £1,060 a month against £1,100 spare is fine; against £950 it is £110 short.
    expect(deriveVehicleResult(hp())!.gap).toBeNull()

    const result = deriveVehicleResult(hp({ housing: '1050' }))!
    expect(result.isAffordable).toBe(false)
    expect(result.verdictSub).toBe('£1,060/month is £110 more than your spare cash.')
    expect(result.gap?.monthly).toBe(110)
    expect(result.gap?.yardstick).toEqual({ kind: 'plan', monthly: 1060 })
    expect(result.gap?.essentials).toBe(1050)
    expect(result.gap?.requiredTakeHomeMonthly).toBe(result.requiredTakeHomeMonthly)
  })

  it('has no gap when the car fits exactly, and a 1p gap a penny over', () => {
    expect(deriveVehicleResult(hp({ housing: '940' }))!.gap).toBeNull()
    const pennyOver = deriveVehicleResult(hp({ housing: '940.01' }))!
    expect(pennyOver.isAffordable).toBe(false)
    expect(pennyOver.gap?.monthly).toBe(0.01)
  })

  it('counts regular saving as committed, and names it for the "free it up" route', () => {
    const result = deriveVehicleResult(hp({ savingsMonthly: '200' }))!
    expect(result.gap?.monthly).toBe(160)
    expect(result.gap?.regularSaving).toBe(200)
    expect(result.gap?.overCommitted).toBe(0)
  })

  it('includes getting spare cash back to £0 when outgoings exceed take-home', () => {
    const result = deriveVehicleResult(hp({ housing: '2100' }))!
    expect(result.gap?.monthly).toBe(1160)
    expect(result.gap?.overCommitted).toBe(100)
  })

  it('judges a cash car on its running costs, as its verdict does', () => {
    const cash = deriveVehicleResult(hp({ vehicleMethod: 'cash', housing: '1980' }))!
    expect(cash.isAffordable).toBe(false)
    expect(cash.gap?.monthly).toBe(40)
    expect(deriveVehicleResult(hp({ vehicleMethod: 'cash' }))!.gap).toBeNull()
  })
})
