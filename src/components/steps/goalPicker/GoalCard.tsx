import { Icon } from '../../Icon'
import type { Goal } from '../../../lib/goals'
import { CARD_WIDTH_VAR, cardGeometry, isHiddenOffset } from './cardGeometry'

interface GoalCardProps {
  goal: Goal
  offset: number
  focused: boolean
  /**
   * How many places from centre a card can sit and still lie wholly inside
   * the stage at the current width (see cardReach). A visible card further
   * out than this is left out of the tab order, though it stays clickable
   * where it peeks in, so Tab never lands on a card the stage clips (#386).
   */
  reach: number
  /** When true, don't animate the horizontal move — the card is jumping across the wrap seam and should re-appear on the other side rather than fly across. */
  teleport: boolean
  onFocus: () => void
  onSelect: () => void
}

/**
 * One cover-flow card in the goal carousel. Clicking an unfocused card brings
 * it to the centre; clicking the focused one selects its goal.
 *
 * A card past the visible band is faded to nothing, so it is also taken out of
 * the tab order and hidden from assistive tech: it used to keep both, which
 * let Tab land on a card nobody could see (#386). A visible card beyond
 * `reach` leaves the tab order only — it is on screen, in part, so it stays
 * in the accessibility tree. Every goal is still reachable by keyboard
 * through the arrows and the dots under the carousel.
 */
export function GoalCard({ goal, offset, focused, reach, teleport, onFocus, onSelect }: GoalCardProps) {
  const geo = cardGeometry(offset)
  const hidden = isHiddenOffset(offset)
  const tabbable = Math.abs(offset) <= reach
  // The text-safe variant: this accent is used for the card border, icon
  // fill, and tag-label text below, and --accent-save fails contrast as
  // text/icon colour in the light theme (see tokens.css).
  const accent = 'var(--accent-save-text)'
  // Opacity still eases (so a wrapped card fades in/out in place) but the
  // transform jumps instantly across the seam when teleporting. The slide's
  // duration is a token so reduced motion can collapse it (see tokens.css).
  const transition = teleport
    ? 'opacity 0.5s ease, background 0.3s ease, border-color 0.3s ease, box-shadow 0.3s ease'
    : 'transform var(--duration-carousel) cubic-bezier(0.16,1,0.3,1), opacity 0.5s ease, background 0.3s ease, border-color 0.3s ease, box-shadow 0.3s ease'

  return (
    <button
      type="button"
      // A "Soon" goal never gets `onSelect` wired up at all, so selecting one
      // is structurally impossible rather than guarded against at the far end
      // (#207). `disabled` below already stops the click, so this changes
      // nothing a user can see — but it is evaluated on every render, which
      // makes it a rule the tests actually exercise, where the old
      // `if (goal.soon) return` inside select() was unreachable dead code.
      onClick={focused && !goal.soon ? onSelect : onFocus}
      disabled={goal.soon && focused}
      tabIndex={tabbable ? undefined : -1}
      aria-hidden={hidden ? true : undefined}
      aria-label={goal.soon ? `${goal.name} (coming soon)` : focused ? `Continue with ${goal.name}` : `Focus ${goal.name}`}
      style={{
        position: 'absolute',
        top: 0,
        left: '50%',
        width: `var(${CARD_WIDTH_VAR})`,
        boxSizing: 'border-box',
        textAlign: 'left',
        borderRadius: 22,
        padding: '30px 26px 26px',
        backdropFilter: 'blur(12px)',
        cursor: goal.soon ? 'not-allowed' : 'pointer',
        fontFamily: 'inherit',
        color: 'var(--text-primary)',
        background: focused ? 'var(--accent-save-bg-card)' : 'var(--tile-bg-neutral)',
        border: `1.5px solid ${focused ? accent : 'var(--divider)'}`,
        boxShadow: focused ? 'var(--shadow-card-focused)' : 'var(--shadow-card)',
        transition,
        ...geo,
      }}
    >
      {goal.soon && (
        <span
          style={{
            position: 'absolute',
            top: 16,
            right: 16,
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            padding: '4px 9px',
            borderRadius: 99,
            background: 'var(--surface-selected)',
            border: '1px solid var(--tile-border-neutral)',
            color: 'var(--text-secondary-mid)',
          }}
        >
          Soon
        </span>
      )}
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 18,
          background: focused ? 'var(--accent-save-bg-chip)' : 'var(--surface-faint)',
          color: focused ? accent : 'var(--icon-chip-fg)',
        }}
      >
        <Icon name={goal.icon} size={26} />
      </div>
      <div
        style={{
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: focused ? accent : 'var(--text-tertiary)',
          marginBottom: 8,
        }}
      >
        {goal.tag}
      </div>
      <div style={{ fontSize: 23, fontWeight: 800, marginBottom: 8 }}>{goal.name}</div>
      <div
        style={{
          fontSize: 13.5,
          fontWeight: 500,
          lineHeight: 1.5,
          color: 'var(--text-secondary-mid)',
          minHeight: 40,
        }}
      >
        {goal.blurb}
      </div>
    </button>
  )
}
