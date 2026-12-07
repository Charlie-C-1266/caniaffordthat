/**
 * The accessible name of a link that opens a new tab: its visible text, then
 * the visually-hidden warning TextLink and SourcesLink add (#379). Spelt out
 * here rather than read from `NEW_TAB_SUFFIX`, so a test fails if the warning
 * itself changes or goes missing.
 */
export const newTabName = (label: string) => `${label} (opens in a new tab)`
