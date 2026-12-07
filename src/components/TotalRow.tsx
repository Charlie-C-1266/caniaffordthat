import { BreakdownRow, type BreakdownValueKind } from './BreakdownRow'

/**
 * The emphasised, rule-topped bottom line of a BreakdownBox (amount left to
 * save / total monthly cost / total payable).
 *
 * `kind` is required and passed straight through, as on BreakdownRow: every
 * total but one is a figure, and SalaryFlip's is prose ("£1,200 to spare"), so
 * each call site says which. See BreakdownRow for why there is no default.
 */
export function TotalRow({ label, value, kind }: { label: string; value: string; kind: BreakdownValueKind }) {
  return <BreakdownRow label={label} value={value} kind={kind} total />
}
