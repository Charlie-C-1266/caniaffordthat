import { LabeledMoneyField } from '../../LabeledMoneyField'
import { SegmentedControl, type SegmentedOption } from '../../SegmentedControl'
import { SliderField } from '../../SliderField'
import { useCalculator } from '../../../state/calculatorContext'
import { spareCashOf } from '../../../lib/budget'
import { fitsWithin, fmt, num, roundPence } from '../../../lib/calculations'
import type { RateMode } from '../../../state/types'
import { SAVE_RATE_RANGE } from '../../../lib/sliderRanges'

/**
 * The amount "Fixed amount" is seeded with when the user switches to it from
 * a share of spare cash. Whole pounds read best in the field, so it is the
 * share rounded to the pound, unless rounding up would take it past spare
 * cash (£1,000.60 at 100% rounds to £1,001) and flip the "Yes" the user was
 * just shown to "No" (#407). Then it is the share to the penny instead, which
 * always fits spare cash to the penny, since the share is at most all of it.
 */
function seedAmount(share: number, spareCash: number): number {
  const wholePounds = Math.round(share)
  return fitsWithin(wholePounds, spareCash) ? wholePounds : roundPence(share)
}

/**
 * The "how long will it take?" input: the user sets their monthly saving either
 * as a share of spare cash (a slider) or as a fixed £ amount they type. Both
 * resolve to the same monthly contribution in `deriveResult`.
 */
export function DurationInput({ accentColor }: { accentColor: string }) {
  const { state, setField, setFields } = useCalculator()

  const spareCash = spareCashOf(state)
  const rateAmount = Math.round((spareCash * state.rate) / 100)
  const rateValueLabel = spareCash > 0 ? `${state.rate}% · ${fmt(rateAmount)}/mo` : `${state.rate}%`

  const amount = num(state.monthlyAmount)
  const amountCaption =
    spareCash > 0 && amount > 0
      ? !fitsWithin(amount, spareCash)
        ? `That's more than your ${fmt(spareCash)} spare cash a month.`
        : `${Math.round((amount / spareCash) * 100)}% of your ${fmt(spareCash)} spare cash.`
      : ''

  // Switching to "fixed amount" seeds the field with the current % equivalent
  // (once), so the handoff between the two inputs feels continuous.
  const chooseMode = (mode: RateMode) => {
    const seed = seedAmount((spareCash * state.rate) / 100, spareCash)
    if (mode === 'amount' && num(state.monthlyAmount) === 0 && seed > 0) {
      setFields({ rateMode: mode, monthlyAmount: String(seed) })
    } else {
      setField('rateMode', mode)
    }
  }

  // The save accent is the active colour for both segments — unlike the pay-mode
  // toggle, this choice doesn't change the app's accent.
  const rateModeOptions: readonly SegmentedOption<RateMode>[] = [
    { value: 'percent', label: '% of spare cash', activeBackground: accentColor, activeColor: 'var(--on-accent-save)' },
    { value: 'amount', label: 'Fixed amount', activeBackground: accentColor, activeColor: 'var(--on-accent-save)' },
  ]

  return (
    <div style={{ marginBottom: 22 }}>
      <div style={{ marginBottom: 18 }}>
        <SegmentedControl
          size="sm"
          options={rateModeOptions}
          value={state.rateMode}
          onChange={chooseMode}
          /*
           * Deliberately not "…your monthly saving": the £ field below is
           * labelled "Monthly saving", and Testing Library's and Playwright's
           * getByLabel match substrings, so a group name containing a field's
           * label makes every such query ambiguous.
           */
          ariaLabel="How you'll set the amount you save"
        />
      </div>

      {state.rateMode === 'amount' ? (
        <div>
          <LabeledMoneyField
            variant="single"
            label="Monthly saving"
            accentColor={accentColor}
            value={state.monthlyAmount}
            onChange={(value) => setField('monthlyAmount', value)}
          />
          {amountCaption && (
            <div style={{ marginTop: 8, fontSize: 'var(--fs-label)', color: 'var(--text-tertiary)', fontWeight: 600 }}>{amountCaption}</div>
          )}
        </div>
      ) : (
        <SliderField
          label="Share of spare cash you'll save"
          valueLabel={rateValueLabel}
          {...SAVE_RATE_RANGE}
          value={state.rate}
          accentColor={accentColor}
          onChange={(value) => setField('rate', value)}
        />
      )}
    </div>
  )
}
