import { useId, type KeyboardEvent } from 'react'
import { StepPanel } from '../StepPanel'
import { RevealTile } from '../RevealTile'
import { Tile } from '../Tile'
import { Eyebrow } from '../Eyebrow'
import { FieldLabel } from '../FieldLabel'
import { Icon } from '../Icon'
import { InfoHint } from '../InfoHint'
import { LabeledMoneyField } from '../LabeledMoneyField'
import { UnderlineInput } from '../UnderlineInput'
import { MoneyInput } from '../MoneyInput'
import { SliderField } from '../SliderField'
import { SummaryBox } from '../SummaryBox'
import { ModeToggle } from './details/ModeToggle'
import { useCalculator } from '../../state/calculatorContext'
import { useDebouncedAdvance } from '../../hooks/useDebouncedAdvance'
import { num, fmt } from '../../lib/calculations'
import { ITEM_NAME_MAX_LENGTH } from '../../lib/fields'
import { OUTGOING_FIELD_KEYS, OUTGOING_FIELD_LABELS, monthlyOutgoingsOf } from '../../lib/budget'
import { goalById, presentationFor } from '../../lib/goals'
import { accentColorFor, accentBgFor } from '../../lib/mode'
import type { DivRefCallback } from '../../lib/refs'
import { COVER_MONTHS_RANGE } from '../../lib/sliderRanges'

interface DetailsStepProps {
  /** Position in the active flow — drives the eyebrow number and where auto-advance lands. */
  index: number
  panelRef: DivRefCallback
  wrapperRef: DivRefCallback
  scrollToIndex: (index: number) => void
}

/** The Details step — the per-goal tailored inputs. Standard goals capture a price (and, for cars, a deposit); the emergency fund sizes a cushion instead. */
export function DetailsStep({ index, panelRef, wrapperRef, scrollToIndex }: DetailsStepProps) {
  const { state, setField } = useCalculator()
  const scheduleAdvance = useDebouncedAdvance(scrollToIndex)
  const goal = goalById(state.goalId)
  // What differs by kind of goal: see KIND_PRESENTATION in lib/goals.ts.
  const presentation = presentationFor(goal).details
  const accent = accentColorFor(state.mode)
  // The price input is named by its own headline rather than a <label>: the
  // visible question *is* the heading, and it changes per goal (each goal's
  // `priceHeadline`), so pointing at it keeps the accessible name in step with
  // the copy instead of duplicating it.
  const priceHeadingId = useId()
  // The "Goal title" label is a real <label>, so this is a plain htmlFor/id
  // pair, as LabeledMoneyField already does for the small fields.
  const nameInputId = useId()
  // The element the step's question is rendered as — see the comment at the
  // call site. A goal with a `priceHeadline` already renders that as the
  // step's one h2, so its question stays a plain div.
  const StepQuestion = goal?.priceHeadline ? 'div' : 'h2'

  const handlePriceChange = (value: string) => {
    setField('itemPrice', value)
    if (num(value) > 0) scheduleAdvance(index, index + 1)
  }

  const handlePriceKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && num(event.currentTarget.value) > 0) scrollToIndex(index + 1)
  }

  // Editing the name after the price is valid counts as "still on this step",
  // so the pending auto-advance from the price field keeps resetting.
  const handleNameChange = (value: string) => {
    setField('itemName', value)
    if (num(state.itemPrice) > 0) scheduleAdvance(index, index + 1)
  }

  const essentials = monthlyOutgoingsOf(state)
  const emergencyTarget = state.coverMonths * essentials

  // MoneyHelper recommends 3-6 months of essential outgoings, aiming for at
  // least 3 (SOURCES.emergencySavings). Tell the user where their choice sits.
  const withinRecommendedBand = state.coverMonths >= 3 && state.coverMonths <= 6
  const coverBandText =
    state.coverMonths < 3
      ? 'Aim for at least 3 months — even a 1-month cushion is a solid start.'
      : withinRecommendedBand
        ? 'Within the recommended 3–6 months.'
        : 'More than the usual 3–6 months — a larger cushion, which is fine.'

  return (
    <StepPanel
      index={index}
      panelRef={panelRef}
      wrapperRef={wrapperRef}
      wrapperHeightVh={presentation.wrapperHeightVh}
      panelStyle={{ background: 'var(--bg-dark-2)' }}
    >
      <RevealTile revealed={Boolean(state.revealed[index])} style={{ width: '100%', display: 'flex', justifyContent: 'center' }}>
        <Tile maxWidth={640} padding={presentation.tilePadding}>
          {!goal ? (
            <p style={{ fontSize: 'var(--fs-body-lg)', color: 'var(--text-secondary)' }}>Scroll back up and pick a goal to get started.</p>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 24 }}>
                <div
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 13,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: accentBgFor(state.mode),
                    color: accent,
                    flexShrink: 0,
                  }}
                >
                  <Icon name={goal.icon} size={24} />
                </div>
                <div>
                  <Eyebrow color={accent} marginBottom={2}>
                    Step {index} — {goal.tag}
                  </Eyebrow>
                  {/*
                   * The step's question. An <h2> only when the goal has no
                   * `priceHeadline`, because that block renders the step's h2
                   * when there is one and a step must not have two (#168).
                   *
                   * Today that means the emergency fund, whose question
                   * ("How big a cushion?") was a plain <div>, so a screen
                   * reader's heading list jumped from the h1 straight to the
                   * Budget step's h2 and the step was missing from the page
                   * outline altogether (#396). `margin: 0` keeps it looking
                   * exactly as it did — a UA h2 margin would move it.
                   */}
                  <StepQuestion style={{ fontSize: 18, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
                    {presentation.heading ?? goal.name}
                    {presentation.hint !== null && <InfoHint text={presentation.hint} />}
                  </StepQuestion>
                </div>
              </div>

              {goal.allowModeToggle && <ModeToggle mode={state.mode} onChange={(mode) => setField('mode', mode)} />}

              {goal.kind === 'emergency' ? (
                <>
                  <div style={{ marginBottom: 24 }}>
                    <SliderField
                      label="Months of cover"
                      valueLabel={`${state.coverMonths} month${state.coverMonths === 1 ? '' : 's'}`}
                      {...COVER_MONTHS_RANGE}
                      value={state.coverMonths}
                      accentColor={accent}
                      onChange={(value) => setField('coverMonths', value)}
                    />
                  </div>
                  <div
                    style={{
                      fontSize: 'var(--fs-label)',
                      fontWeight: 700,
                      color: 'var(--text-tertiary)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em',
                      marginBottom: 12,
                    }}
                  >
                    Your monthly essentials (defaulted to £0 — adjust what applies)
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px 18px', marginBottom: 20 }}>
                    {OUTGOING_FIELD_KEYS.map((key) => (
                      <LabeledMoneyField
                        key={key}
                        label={OUTGOING_FIELD_LABELS[key]}
                        value={state[key]}
                        onChange={(value) => setField(key, value)}
                      />
                    ))}
                  </div>
                  <SummaryBox>
                    That's <strong style={{ color: 'var(--text-primary)' }}>{fmt(emergencyTarget)}</strong> — {state.coverMonths} month
                    {state.coverMonths === 1 ? '' : 's'} of your {fmt(essentials)} monthly essentials.
                    <div
                      style={{
                        marginTop: 10,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 'var(--fs-label)',
                        fontWeight: 600,
                        color: withinRecommendedBand ? accent : 'var(--text-tertiary)',
                      }}
                    >
                      {withinRecommendedBand && <Icon name="check" size={14} color={accent} strokeWidth={2.5} />}
                      {coverBandText}
                    </div>
                  </SummaryBox>
                </>
              ) : (
                <>
                  {goal.showName && (
                    <div style={{ marginBottom: 30 }}>
                      <FieldLabel htmlFor={nameInputId}>
                        Goal title <span style={{ color: 'var(--text-tertiary)', fontWeight: 500 }}>· optional</span>
                      </FieldLabel>
                      <UnderlineInput
                        id={nameInputId}
                        value={state.itemName}
                        onChange={handleNameChange}
                        placeholder={goal.namePlaceholder}
                        fontSize="var(--fs-input-sm)"
                        accentColor={accent}
                        maxLength={ITEM_NAME_MAX_LENGTH}
                      />
                    </div>
                  )}
                  <h2
                    id={priceHeadingId}
                    style={{ fontSize: 'var(--fs-input-md)', fontWeight: 800, letterSpacing: '-0.02em', margin: '0 0 20px' }}
                  >
                    {goal.priceHeadline}
                  </h2>
                  <MoneyInput
                    ariaLabelledBy={priceHeadingId}
                    value={state.itemPrice}
                    onChange={handlePriceChange}
                    onKeyDown={handlePriceKeyDown}
                    accentColor={accent}
                    fontSize="var(--fs-price)"
                    prefixFontSize="var(--fs-prefix-lg)"
                    prefixTop={6}
                    paddingBottom={14}
                    paddingLeft="var(--pad-price-left)"
                  />
                  {goal.kind === 'vehicle' && (
                    <div style={{ marginTop: 30 }}>
                      <LabeledMoneyField
                        variant="single"
                        label={goal.depositLabel}
                        value={state.savings}
                        onChange={(value) => setField('savings', value)}
                        onKeyDown={handlePriceKeyDown}
                      />
                    </div>
                  )}
                  <div style={{ marginTop: 26, fontSize: 'var(--fs-helper)', color: 'var(--text-tertiary-dim)' }}>
                    Press Enter, or just pause — we'll move on ↓
                  </div>
                </>
              )}
            </>
          )}
        </Tile>
      </RevealTile>
    </StepPanel>
  )
}
