/**
 * What a screen reader hears after the name of a link that opens a new tab
 * (#379), in a `.visually-hidden` span so the link looks as it always has.
 * Shared by TextLink and SourcesLink, the only two places a link opens a new
 * tab, so the warning can't drift between them.
 *
 * Its own module rather than an export of TextLink.tsx: a component module
 * that also exports plain values breaks React Fast Refresh (see
 * iconRegistry.ts).
 */
export const NEW_TAB_SUFFIX = ' (opens in a new tab)'
