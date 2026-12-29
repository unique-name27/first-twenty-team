// One day's items in full: the day panel beside the month, and the days of the list.
import { Swatch } from '@/features/home/Swatch'
import { Badge } from '@/ui'
import type { CalendarItem } from './logic'

export function DayItems({ items }: { items: CalendarItem[] }) {
  return (
    <ul>
      {items.map((i) => (
        <li key={i.key} className="border-b border-line last:border-b-0">
          <ItemLine item={i} />
        </li>
      ))}
    </ul>
  )
}

function ItemLine({ item: i }: { item: CalendarItem }) {
  const body = (
    <>
      <Swatch section={i.section} holiday={i.kind === 'holiday'} className="mt-1.5" />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-snug font-semibold text-ink">{i.title}</span>
        {i.detail && <span className="block text-[13.5px] text-ink-2">{i.detail}</span>}
      </span>
      {i.pending && <Badge tone="warn">Pending</Badge>}
      {i.statutory && <Badge tone="bad">Legal</Badge>}
    </>
  )
  const cls = 'flex min-h-11 items-start gap-2.5 py-2.5'
  return i.href ? (
    <a href={i.href} className={`${cls} hover:underline`}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  )
}
