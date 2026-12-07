import { InfoHint } from '../../InfoHint'

interface StepTitleProps {
  /** The title text: the goal's name, or the emergency fund's question. */
  title: string
  /** An info hint shown inline after the title, or `null` for none. */
  hint: string | null
  /** Whether the title is the step's question, and so its `<h2>`. A priced goal's question is its price headline instead. */
  isHeading: boolean
}

/**
 * The Details step's title beside the goal icon, with any info hint inline
 * after it. For the emergency fund, which has no price headline, it is the
 * step's `<h2>` (#396); for a priced goal it is a plain line, so the step
 * still has one h2. It looks the same either way: the h2 takes its size and
 * weight from the row and loses the browser's margin.
 *
 * The hint sits beside the heading rather than inside it. Inside, the "?"
 * button's name (the whole hint) would become part of the heading's name, so
 * a screen reader's list of headings would read the hint out every time.
 */
export function StepTitle({ title, hint, isHeading }: StepTitleProps) {
  const Title = isHeading ? 'h2' : 'span'
  return (
    <div style={{ fontSize: 18, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
      <Title style={{ margin: 0, fontSize: 'inherit', fontWeight: 'inherit' }}>{title}</Title>
      {hint !== null && <InfoHint text={hint} />}
    </div>
  )
}
