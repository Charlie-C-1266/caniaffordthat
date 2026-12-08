import { BreakdownRow, type BreakdownValueKind } from './BreakdownRow'

/**
 * The emphasised, rule-topped bottom line of a BreakdownBox (amount left to
 * save / total monthly cost / total payable).
 *
 * `kind` is required and passed straight through, as on BreakdownRow: every
 * total today is a figure, but a prose one ("£1,200 to spare", as the salary
 * panel #443 replaced had) is laid out like any text value, so each call site
 * says which. See BreakdownRow for why there is no default.
 */
export function TotalRow({ label, value, kind }: { label: string; value: string; kind: BreakdownValueKind }) {
  return <BreakdownRow label={label} value={value} kind={kind} total />
}
