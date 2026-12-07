import { ThemeToggle } from '../../components/ThemeToggle'

/** The doc pages' shared header: brand mark, the theme toggle, and a way back to the calculator. */
export function PageHeader({ accentColor = 'var(--accent-save)' }: { accentColor?: string }) {
  return (
    <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 44 }}>
      <a href="/" style={{ display: 'flex', alignItems: 'center', gap: 9, textDecoration: 'none' }}>
        {/*
         * `flexShrink: 0` because the mark is a flex item beside a wordmark
         * that does not wrap: without it the default `flex-shrink: 1` squashed
         * the square into a 14x20px bar at 320px, widening back to 20x20 only
         * at 768px (#411). The calculator's own BrandMark (App.tsx) has always
         * set it; this header was the one that drifted. `display: inline-block`
         * went with it — a flex item is already blockified.
         */}
        <span style={{ width: 20, height: 20, borderRadius: 5, background: accentColor, flexShrink: 0 }} />
        <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Can I Afford That?</span>
      </a>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <a href="/" style={{ color: 'var(--text-secondary)', textDecoration: 'underline', fontSize: 'var(--fs-helper)', fontWeight: 600 }}>
          ← Back to the calculator
        </a>
        <ThemeToggle />
      </div>
    </header>
  )
}
