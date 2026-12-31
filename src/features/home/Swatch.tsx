// The small square that says which section something belongs to (Home and Calendar). The section's name or the
// filter's label always says it too, so color is never the only sign.
import { cx } from '@/ui'
import type { BoardSection } from './board'

const SWATCH: Record<BoardSection, string> = { compliance: 'bg-[var(--cat-4)]', hiring: 'bg-[var(--cat-1)]', people: 'bg-[var(--cat-2)]', comp: 'bg-[var(--cat-3)]' }

export function Swatch({ section, holiday, className }: { /** null: no section of its own, an outlined square. */ section: BoardSection | null; /** Striped, like the day itself. */ holiday?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(section ? cx('ft-homeswatch', `ft-homeswatch--${section}`, SWATCH[section]) : holiday ? 'ft-hatch border border-ink-3' : 'border-2 border-ink-3', 'inline-block h-3 w-3 shrink-0 rounded-sm', className)}
    />
  )
}
