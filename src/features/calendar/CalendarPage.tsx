// The Calendar page (#calendar[.team|.list]): everything with a date, from every section.
//   Month  what is happening: time off as bars, everything else in its day, the chosen day in full beside it
//   Team   who is around: a row per person, grouped by team
//   List   what is next, in order, with nothing cut off
// Filters apply to all three. Data and who may see what: logic.ts.
import { useMemo, useRef, useState } from 'react'
import { links } from '@/app/router'
import type { PageProps } from '@/app/routes'
import { useViewer } from '@/app/useViewer'
import { monthEnd, monthStart, monthWeeks, shiftMonth, shortRange, weekMonday } from '@/features/timeoff/logic'
import { Swatch } from '@/features/home/Swatch'
import { useShown } from '@/lib/useShown'
import { addDays, type ISODate, parseDate, today } from '@/lib/dates'
import { useDB } from '@/store/db'
import { Button, cx, Icon, IconButton, PageHeader, Segmented } from '@/ui'
import { CalendarFiles, EXPORT_DAYS } from './CalendarFiles'
import { ListView } from './ListView'
import { calendarItems, type CalendarKind, comingUp, KINDS } from './logic'
import { loadMine, type MyCalendar, myItems } from './mine'
import { MonthView } from './MonthView'
import { TeamView } from './TeamView'

/** How far ahead 'Coming up' looks. */
const AHEAD_DAYS = 60

type View = 'month' | 'team' | 'list'

function monthTitle(d: ISODate): string {
  return parseDate(d).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

export function CalendarPage({ route }: PageProps) {
  const db = useDB((s) => s.db)
  const viewer = useViewer()
  const date = today()
  const view: View = route.segments[1] === 'team' || route.segments[1] === 'list' ? route.segments[1] : 'month'
  const [active, setActive] = useState<ISODate>(date)
  const [off, setOff] = useState<ReadonlySet<CalendarKind>>(new Set())
  const [files, setFiles] = useState(false)
  const [mine, setMine] = useState<MyCalendar | null>(loadMine)
  const probe = useRef<HTMLSpanElement>(null)
  const roomy = useShown(probe)

  const month = monthStart(active)
  const weeks = useMemo(() => monthWeeks(month), [month])
  // A month of columns does not fit a phone: Team shows the chosen day's week there.
  const byWeek = view === 'team' && !roomy
  const from = weeks[0][0]
  // The list runs on past the month's end, so late in a month it still says what is next.
  const to = view === 'list' ? addDays(monthEnd(month), 14) : weeks[weeks.length - 1][6]
  const all = useMemo(() => [...calendarItems(db, viewer, date, from, to), ...myItems(mine, from, to)], [db, viewer, date, from, to, mine])
  const items = useMemo(() => all.filter((i) => !off.has(i.kind)), [all, off])
  const holidays = useMemo(() => new Map(db.holidays.map((h) => [h.date, h.name])), [db.holidays])
  // What comes after the chosen day, however late in the month it is.
  const next = useMemo(() => {
    const [a, b] = [addDays(active, 1), addDays(active, AHEAD_DAYS)]
    return comingUp([...calendarItems(db, viewer, date, a, b), ...myItems(mine, a, b)].sort((x, y) => x.from.localeCompare(y.from)), active, off)
  }, [db, viewer, date, active, off, mine])
  const outgoing = useMemo(() => (files ? calendarItems(db, viewer, date, date, addDays(date, EXPORT_DAYS)).filter((i) => !off.has(i.kind)) : []), [files, db, viewer, date, off])
  // Employees have no deadlines, payroll or tasks to filter.
  const kinds = KINDS.filter((k) => (k.kind === 'mine' ? !!mine : viewer.role === 'admin' || (k.kind !== 'deadline' && k.kind !== 'payroll' && k.kind !== 'task')))

  /** Another week, or another month: its 1st, or today when it is this month. */
  const step = (n: number) => {
    const next = shiftMonth(month, n)
    setActive(byWeek ? addDays(active, 7 * n) : next === monthStart(date) ? date : next)
  }
  const unit = byWeek ? 'week' : 'month'
  const monday = weekMonday(active)
  const title = byWeek ? shortRange(monday, addDays(monday, 6)) : monthTitle(month)
  const toggle = (k: CalendarKind) => {
    const next = new Set(off)
    if (!next.delete(k)) next.add(k)
    setOff(next)
  }

  return (
    <div className="ft-calendar">
      {/* Shown at md and up only: how the page knows whether a month of columns fits. */}
      <span ref={probe} aria-hidden className="hidden md:block" />
      <PageHeader
        title="Calendar"
        subtitle="Who's out, who's starting, interviews, deadlines and paydays, in one place."
        actions={
          <>
          <Button icon="download" onClick={() => setFiles(true)}>
            Import or export
          </Button>
          <Segmented<View>
            label="Calendar view"
            value={view}
            onChange={(v) => {
              window.location.hash = v === 'month' ? links.calendar() : links.calendar(v)
            }}
            options={[
              { value: 'month', label: 'Month' },
              { value: 'team', label: 'Team' },
              { value: 'list', label: 'List' },
            ]}
          />
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex items-center gap-1">
          <IconButton icon="chevron-left" label={`Previous ${unit}`} variant="secondary" onClick={() => step(-1)} />
          <IconButton icon="chevron-right" label={`Next ${unit}`} variant="secondary" onClick={() => step(1)} />
          <Button onClick={() => setActive(date)}>
            Today
          </Button>
        </div>
        <h2 className="font-display text-[21px] leading-tight font-bold text-ink" aria-live="polite">
          {title}
        </h2>
      </div>
      <div role="group" aria-label="Show" className="mb-4 flex flex-wrap gap-2">
        {kinds.map((k) => {
          const on = !off.has(k.kind)
          return (
            <button
              key={k.kind}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => toggle(k.kind)}
              className={cx(
                'ft-calfilter inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-[14px] font-semibold',
                on ? 'ft-calfilter--on border-line-strong bg-surface text-ink' : 'border-dashed border-line-strong text-ink-3',
              )}
            >
              {on ? <Swatch section={k.section} holiday={k.kind === 'holiday'} /> : <Icon name="x" size={13} className="shrink-0" />}
              {k.label}
            </button>
          )
        })}
      </div>
      {view === 'month' && <MonthView items={items} next={next} weeks={weeks} month={month} active={active} onPick={setActive} date={date} holidays={holidays} />}
      {view === 'team' && (
        <TeamView items={items} date={date} holidays={holidays} days={byWeek ? daysFrom(monday, 7) : daysFrom(month, Number(monthEnd(month).slice(8, 10)))} title={title} />
      )}
      {view === 'list' && <ListView items={items} weeks={weeks} month={month} active={active} onPick={setActive} date={date} to={to} holidays={holidays} />}
      <CalendarFiles open={files} onClose={() => setFiles(false)} date={date} companyName={db.company.name} items={outgoing} mine={mine} onMine={setMine} />
      <p className="mt-4 text-[13px] text-ink-3">Leave and sick time show as "out" with no reason. Open a person's page for the details you may see.</p>
    </div>
  )
}

function daysFrom(first: ISODate, n: number): ISODate[] {
  return Array.from({ length: n }, (_, i) => addDays(first, i))
}
