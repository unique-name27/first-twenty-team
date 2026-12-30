// List: a small month for jumping to a date, and the days that have something on, grouped by week. Each item
// shows in full. Someone on a long absence is listed once, then in one quiet line on later days.
import { useMemo } from 'react'
import { fmtDay, fmtShort, type ISODate, isWeekday } from '@/lib/dates'
import { cx, EmptyState } from '@/ui'
import { DayItems } from './DayItems'
import { type CalendarItem, itemsOn, listWeeks } from './logic'
import { longDay, WEEKDAYS } from './MonthView'

type Props = {
  items: CalendarItem[]
  weeks: ISODate[][]
  month: ISODate
  active: ISODate
  onPick: (d: ISODate) => void
  date: ISODate
  /** The last day the list covers. */
  to: ISODate
  holidays: ReadonlyMap<ISODate, string>
}

export function ListView({ items, weeks, month, active, onPick, date, to, holidays }: Props) {
  const off = useMemo(() => new Set(holidays.keys()), [holidays])
  const list = useMemo(() => listWeeks(items, active, to, off), [items, active, to, off])
  return (
    <div className="grid items-start gap-4 md:grid-cols-[272px_minmax(0,1fr)]">
      <section aria-label="Jump to a day" className="ft-panel rounded-2xl border border-line bg-surface md:sticky md:top-20">
        <div className="p-3">
          <div aria-hidden className="grid grid-cols-7 text-center text-[12px] font-semibold text-ink-2">
            {WEEKDAYS.map((w) => (
              <span key={w} className="py-1">
                {w[0]}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {weeks.flat().map((d) => {
              const inMonth = d.slice(0, 7) === month.slice(0, 7)
              const on = itemsOn(items, d, off).length
              if (!inMonth) return <span key={d} />
              return (
                <button
                  key={d}
                  type="button"
                  aria-label={`${longDay(d)}, ${on ? `${on} on` : 'nothing on'}`}
                  aria-current={d === date ? 'date' : undefined}
                  aria-pressed={d === active}
                  onClick={() => onPick(d)}
                  className={cx(
                    'flex h-10 flex-col items-center justify-center rounded-md text-[13.5px] hover:bg-surface-2',
                    d === active ? 'bg-ink font-bold text-paper hover:bg-ink' : d === date ? 'font-bold text-ink underline underline-offset-2' : isWeekday(d) ? 'text-ink' : 'text-ink-3',
                  )}
                >
                  <span className="num leading-none">{Number(d.slice(8, 10))}</span>
                  <span aria-hidden className={cx('mt-1 h-1 w-1 rounded-full', on ? 'bg-current' : 'bg-transparent')} />
                </button>
              )
            })}
          </div>
          <p className="px-1 pt-2 text-[12.5px] text-ink-2">Pick a day to start the list there.</p>
        </div>
      </section>
      <div className="ft-panel min-w-0 rounded-2xl border border-line bg-surface">
        <div className="p-5">
          {list.length === 0 ? (
            <EmptyState as="h3" icon="calendar" title="Nothing on these days" body="Try another month, or turn a filter back on." />
          ) : (
            list.map((w) => (
              <section key={w.monday} aria-label={`Week of ${fmtShort(w.monday)}`} className="mb-5 last:mb-0">
                <h3 className="border-b border-line-strong pb-1.5 text-[14px] font-bold text-ink">Week of {fmtShort(w.monday)}</h3>
                {w.days.map((d) => (
                  <div key={d.date} className="grid gap-x-4 border-b border-line py-1.5 last:border-b-0 sm:grid-cols-[112px_minmax(0,1fr)]">
                    <h4 className={cx('pt-2.5 text-[14px]', d.date === date ? 'font-bold text-ink' : 'font-semibold text-ink-2')}>{d.date === date ? `Today, ${fmtShort(d.date)}` : fmtDay(d.date)}</h4>
                    <div>
                      <DayItems items={d.items} />
                      {d.alsoOut.length > 0 && <p className="pb-2 text-[13.5px] text-ink-2">Also out: {d.alsoOut.map((i) => i.short).join(', ')}</p>}
                    </div>
                  </div>
                ))}
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
