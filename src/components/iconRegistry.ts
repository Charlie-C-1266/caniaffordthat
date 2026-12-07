import {
  ArrowRight,
  Banknote,
  CalendarClock,
  Car,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Gem,
  HelpCircle,
  House,
  KeyRound,
  Landmark,
  Moon,
  Plane,
  ShoppingBag,
  Sun,
  Umbrella,
  X,
  type LucideIcon,
} from 'lucide-react'

// The Lucide icons used across the app, keyed by the kebab-case names stored in
// the goal config (see lib/goals.ts) and referenced by UI chrome. Kept as one
// small registry so components pass a name string rather than importing icon
// components individually.
//
// Deliberately its own module rather than part of Icon.tsx: a component module
// that also exports plain values breaks React Fast Refresh, which is what
// `react(only-export-components)` warns about. Same split as
// state/calculatorContext.ts vs CalculatorProvider.tsx.
export const ICONS = {
  house: House,
  car: Car,
  plane: Plane,
  gem: Gem,
  umbrella: Umbrella,
  'shopping-bag': ShoppingBag,
  'arrow-right': ArrowRight,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  // AboutYourPay's disclosure chevron.
  'chevron-down': ChevronDown,
  check: Check,
  'help-circle': HelpCircle,
  x: X,
  // Vehicle flow: the four purchase-method cards.
  banknote: Banknote,
  'key-round': KeyRound,
  'calendar-clock': CalendarClock,
  landmark: Landmark,
  // TextLink's new-tab marker (#379).
  'external-link': ExternalLink,
  // Theme toggle.
  sun: Sun,
  moon: Moon,
} satisfies Record<string, LucideIcon>

/** A registered icon name — a compile error (not a silently blank icon) if a caller or the goal config typos one. */
export type IconName = keyof typeof ICONS

/**
 * Every registered icon name, at runtime. `IconName` only exists at compile
 * time, so this is what lets a test walk the whole registry (and check the
 * goal config's names against it) instead of hand-listing the keys.
 */
export const ICON_NAMES = Object.keys(ICONS) as readonly IconName[]
