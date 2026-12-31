// Month: weeks as rows. Time off is a bar across the days it covers; everything else sits in its day, two at
// most, then "+1 more". The chosen day is listed in full beside the grid (under it on a phone, where bars
// become thin lines and items small squares). A keyboard grid, with the same keys as People, Time off.
import { useEffect, useMemo, useRef } from 'react'
import { monthStart, shiftMonth, weekMonday } from '@/features/timeoff/logic'
import { Swatch } from '@/features/home/Swatch'
import { addDays, fmtMonth, fmtShort, type ISODate, isWeekday, parseDate } from '@/lib/dates'
import { plural } from '@/lib/format'
import { Badge, cx } from '@/ui'
import { DayItems } from './DayItems'
import { type CalendarItem, itemsOn, weekBars } from './logic'

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const MAX_LANES = 3
/** Weekends are narrower than workdays, except on a phone, where every column is needed for a finger. */
const COLUMNS = 'grid grid-cols-7 md:grid-cols-[repeat(5,minmax(0,1fr))_repeat(2,minmax(0,0.6fr))]'
const MAX_ITEMS = 2

export function longDay(d: ISODate): string {
  return parseDate(d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
}

type Props = {
  items: CalendarItem[]
  /** What comes after the chosen day. */
  next: CalendarItem[]
  weeks: ISODate[][]
  month: ISODate
  active: ISODate
  onPick: (d: ISODate) => void
  date: ISODate
  holidays: ReadonlyMap<ISODate, string>
}

export function MonthView({ items, next, weeks, month, active, onPick, date, holidays }: Props) {
  const cells = useRef(new Map<ISODate, HTMLDivElement>())
  const moveFocus = useRef(false)
  const off = useMemo(() => new Set(holidays.keys()), [holidays])
  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    cells.current.get(active)?.focus()
  }, [active])

  const go = (d: ISODate) => {
    moveFocus.current = true
    onPick(d)
  }
  const onKey = (e: React.KeyboardEvent) => {
    const to: Record<string, ISODate> = {
      ArrowLeft: addDays(active, -1),
      ArrowRight: addDays(active, 1),
      ArrowUp: addDays(active, -7),
      ArrowDown: addDays(active, 7),
      Home: weekMonday(active),
      End: addDays(weekMonday(active), 6),
      PageUp: shiftMonth(active, -1),
      PageDown: shiftMonth(active, 1),
    }
    if (!to[e.key] || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    go(to[e.key])
  }
  const chosen = itemsOn(items, active, off)

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_270px] xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="ft-panel ft-calgrid min-w-0 overflow-hidden rounded-2xl border border-line bg-surface">
        <div role="grid" aria-label={`Calendar, ${fmtMonth(month)}`} onKeyDown={onKey}>
          <div role="row" className={cx(COLUMNS, 'border-b border-line')}>
            {WEEKDAYS.map((w) => (
              <div key={w} role="columnheader" aria-label={w} className="px-2 py-2 text-[12.5px] font-semibold text-ink-2 max-md:text-center">
                <span aria-hidden className="md:hidden">
                  {w[0]}
                </span>
                <span aria-hidden className="max-md:hidden">
                  {w.slice(0, 3)}
                </span>
              </div>
            ))}
          </div>
          {weeks.map((week) => {
            const bars = weekBars(items, week)
            return (
              <div key={week[0]} role="row" className={cx(COLUMNS, 'relative border-b border-line last:border-b-0')}>
                {week.map((d, col) => {
                  const holiday = holidays.get(d)
                  const on = itemsOn(items, d, off)
                  const rest = on.filter((i) => i.kind !== 'timeoff' && i.kind !== 'holiday')
                  // One more than the limit fits in the "+1 more" line's own place.
                  const shown = rest.length > MAX_ITEMS + 1 ? rest.slice(0, MAX_ITEMS) : rest.slice(0, MAX_ITEMS + 1)
                  const hiddenBars = bars.filter((b) => b.lane >= MAX_LANES && b.start <= col && b.end >= col).length
                  const more = rest.length - shown.length + hiddenBars
                  // Room for the bars over this day only, so other days start at the top.
                  const lanes = Math.min(MAX_LANES, bars.reduce((n, b) => (b.start <= col && b.end >= col ? Math.max(n, b.lane + 1) : n), 0))
                  const isToday = d === date
                  const chosenDay = d === active
                  return (
                    <div
                      key={d}
                      ref={(el) => {
                        if (el) cells.current.set(d, el)
                        else cells.current.delete(d)
                      }}
                      role="gridcell"
                      tabIndex={chosenDay ? 0 : -1}
                      aria-selected={chosenDay}
                      aria-current={isToday ? 'date' : undefined}
                      aria-label={[longDay(d), holiday ? `holiday: ${holiday}` : '', on.length ? `${plural(on.length, 'item')}: ${on.map((i) => `${i.title}${i.pending ? ' (pending)' : ''}`).join(', ')}` : 'nothing on'].filter(Boolean).join('. ')}
                      onClick={() => go(d)}
                      className={cx(
                        'ft-calday min-h-16 min-w-0 cursor-pointer border-r border-line p-1 last:border-r-0 md:min-h-[116px] md:p-1.5',
                        !isWeekday(d) ? 'ft-calday--off bg-surface-2' : holiday ? 'ft-calday--holiday ft-hatch' : '',
                        chosenDay && 'ft-calday--on outline-2 -outline-offset-2 outline-accent',
                      )}
                    >
                      <div aria-hidden>
                        <div className="flex h-7 min-w-0 items-center gap-1.5 max-md:justify-center">
                          <span
                            className={cx(
                              'num inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-[13px] font-bold',
                              isToday ? 'bg-ink text-paper' : d.slice(0, 7) === month.slice(0, 7) ? 'text-ink' : 'font-normal text-ink-3',
                            )}
                          >
                            {Number(d.slice(8, 10))}
                          </span>
                          {holiday && <span className="line-clamp-2 text-[12px] leading-[14px] font-semibold text-ink-2 max-md:hidden">{holiday}</span>}
                        </div>
                        <div className="md:hidden" style={{ height: lanes * 6 }} />
                        <div className="max-md:hidden" style={{ height: lanes * 25 }} />
                        <div className="flex flex-wrap justify-center gap-1 pt-1 md:hidden">
                          {rest.slice(0, 4).map((i) => (
                            <Swatch key={i.key} section={i.section} className="!h-2 !w-2" />
                          ))}
                        </div>
                        <ul className="flex flex-col gap-0.5 max-md:hidden">
                          {shown.map((i) => (
                            <li key={i.key} className={cx('ft-homechip', i.section && `ft-homechip--${i.section}`, 'flex items-start gap-1.5 rounded-md bg-surface-2 px-1.5 py-0.5')}>
                              <Swatch section={i.section} className="mt-[5px] !h-2 !w-2" />
                              <span className="line-clamp-2 min-w-0 break-words text-[12.5px] leading-[18px] font-semibold text-ink">{i.short}</span>
                            </li>
                          ))}
                          {more > 0 && <li className="px-1.5 text-[12.5px] font-semibold text-ink-2">+{more} more</li>}
                        </ul>
                      </div>
                    </div>
                  )
                })}
                {bars
                  .filter((b) => b.lane < MAX_LANES)
                  .map((b) => (
                    <BarLine key={b.item.key} bar={b} />
                  ))}
              </div>
            )
          })}
        </div>
      </div>
      <section aria-labelledby="calendar-day" className="ft-panel min-w-0 rounded-2xl border border-line bg-surface lg:sticky lg:top-20">
        <div className="p-5">
          <h3 id="calendar-day" className="text-[17px] leading-tight font-bold text-ink">
            {active === date ? 'Today, ' : ''}
            {longDay(active)}
          </h3>
          <p className="mb-1 text-[13.5px] text-ink-2">
            {monthStart(active) !== month ? '' : chosen.length ? plural(chosen.length, 'item') : !isWeekday(active) ? 'Weekend, nothing on.' : 'Nothing on this day.'}
          </p>
          <DayItems items={chosen} />
          {next.length > 0 && (
            <>
              <h3 className="mt-5 border-b border-line-strong pb-1.5 text-[15px] font-bold text-ink">Coming up</h3>
              <ul>
                {next.map((i) => (
                  <li key={i.key} className="border-b border-line last:border-b-0">
                    <button type="button" onClick={() => go(i.from)} className="flex min-h-11 w-full items-start gap-2.5 py-2.5 text-left text-[14px] text-ink hover:underline">
                      <span className="num w-[52px] shrink-0 font-semibold whitespace-nowrap">{fmtShort(i.from)}</span>
                      <Swatch section={i.section} holiday={i.kind === 'holiday'} className="mt-1" />
                      <span className="min-w-0 flex-1">{i.title}</span>
                      {i.pending && <Badge tone="warn">Pending</Badge>}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </div>
  )
}

function BarLine({ bar: b }: { bar: ReturnType<typeof weekBars>[number] }) {
  // Placed by grid column, so a bar follows its days whatever their widths.
  const place = { gridColumn: `${b.start + 1} / ${b.end + 2}`, gridRow: 1, left: b.continuesBefore ? 0 : 4, right: b.continuesAfter ? 0 : 5 }
  const look = cx(
    'ft-calbar ft-homechip ft-homechip--people pointer-events-none absolute border',
    b.item.pending ? 'border-dashed border-warn' : 'border-transparent bg-accent-soft',
    !b.continuesBefore && 'rounded-l-md',
    !b.continuesAfter && 'rounded-r-md',
  )
  return (
    <>
      <div aria-hidden className={cx(look, 'ft-calbar--line h-1 !bg-[var(--cat-2)] md:hidden')} style={{ ...place, top: 34 + b.lane * 6 }} />
      <div aria-hidden className={cx(look, 'flex h-[22px] items-center overflow-hidden px-2 max-md:hidden')} style={{ ...place, top: 34 + b.lane * 25 }}>
        <span className="truncate text-[12.5px] font-semibold text-ink">
          {b.item.short} out{b.item.pending ? ' (pending)' : ''}
        </span>
      </div>
    </>
  )
}
