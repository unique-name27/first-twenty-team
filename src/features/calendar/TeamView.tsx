// Team: a row per person, grouped by team, and a column per day (a month, or one week on a phone). Company rows
// sit above the people and a count of who is out below them; the names of the events are listed under the grid.
import { Fragment, useMemo } from 'react'
import { links } from '@/app/router'
import { Swatch } from '@/features/home/Swatch'
import { fullName } from '@/domain/people'
import { fmtDay, fmtShort, type ISODate, isWeekday, parseDate } from '@/lib/dates'
import { plural } from '@/lib/format'
import { useDB } from '@/store/db'
import { cx } from '@/ui'
import { type CalendarItem, type CalendarKind, itemsOn, teamGroups } from './logic'

const COMPANY_ROWS: Array<{ label: string; kinds: CalendarKind[] }> = [
  { label: 'Hiring', kinds: ['start', 'interview'] },
  { label: 'Deadlines and tasks', kinds: ['deadline', 'task'] },
  { label: 'Payroll', kinds: ['payroll'] },
]

type Props = { items: CalendarItem[]; days: ISODate[]; date: ISODate; holidays: ReadonlyMap<ISODate, string>; title: string }

export function TeamView({ items, days, date, holidays, title }: Props) {
  const db = useDB((s) => s.db)
  const groups = useMemo(() => teamGroups(db, items, days, date), [db, items, days, date])
  const off = useMemo(() => new Set(holidays.keys()), [holidays])
  const [first, last] = [days[0], days[days.length - 1]]
  const events = items.filter((i) => i.kind !== 'timeoff' && i.kind !== 'mine' && i.from >= first && i.from <= last)
  const rows = COMPANY_ROWS.map((r) => ({ ...r, items: events.filter((i) => r.kinds.includes(i.kind)) })).filter((r) => r.items.length)
  const shade = (d: ISODate) => cx('border-l border-line', !isWeekday(d) ? 'ft-calday--off bg-surface-2' : off.has(d) && 'ft-calday--holiday ft-hatch', d === date && 'ft-calteam__today bg-accent-soft')
  const name = 'sticky left-0 z-[1] bg-surface pr-3 pl-4 text-left align-middle'
  const groupRow = (label: string) => (
    <tr>
      <th scope="colgroup" colSpan={days.length + 1} className="border-t border-line px-4 pt-3 pb-1 text-left text-[13px] font-bold text-ink">
        {label}
      </th>
    </tr>
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="ft-panel ft-calteam overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full table-fixed border-collapse text-[14px]">
          <caption className="sr-only">Who is around, {title}</caption>
          <colgroup>
            <col className="w-[124px] md:w-[168px]" />
            {days.map((d) => (
              <col key={d} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <td className={name} />
              {days.map((d) => (
                <th key={d} scope="col" aria-label={`${fmtDay(d)}${holidays.has(d) ? `, holiday: ${holidays.get(d)}` : ''}`} className={cx(shade(d), 'py-1.5 text-center leading-tight')}>
                  <span aria-hidden className={cx('num block text-[13px] font-bold', d === date ? 'text-accent-soft-ink' : 'text-ink')}>
                    {Number(d.slice(8, 10))}
                  </span>
                  <span aria-hidden className={cx('block text-[11.5px] font-normal', d === date ? 'text-accent-soft-ink' : 'text-ink-2')}>
                    {parseDate(d).toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 1)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length > 0 && groupRow('Company')}
            {rows.map((r) => (
              <tr key={r.label} className="h-9 border-t border-line">
                <th scope="row" className={cx(name, 'text-[13.5px] font-normal text-ink')}>
                  {r.label}
                </th>
                {days.map((d) => {
                  const on = r.items.filter((i) => i.from === d)
                  return (
                    <td key={d} className={cx(shade(d), 'p-0 text-center whitespace-nowrap')} title={on.map((i) => i.title).join('\n') || undefined}>
                      {on.length > 0 && (
                        <>
                          <Swatch section={on[0].section} />
                          {on.length > 1 && (
                            <span aria-hidden className="num ml-0.5 text-[11.5px] font-semibold text-ink-2">
                              {on.length}
                            </span>
                          )}
                          <span className="sr-only">{on.map((i) => i.title).join(', ')}</span>
                        </>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
            {groups.map((g) => (
              <Fragment key={g.id}>
                {groupRow(g.name)}
                {g.rows.map(({ person, cells }) => (
                  <tr key={person.id} className="h-9 border-t border-line">
                    <th scope="row" className={cx(name, 'p-0 text-[13.5px] font-normal')}>
                      <a href={links.person(person.id)} title={fullName(person)} className="block truncate py-2 text-ink hover:underline">
                        {fullName(person)}
                      </a>
                    </th>
                    {cells.map((c) =>
                      c.item ? (
                        <td key={c.from} colSpan={c.span} className="border-l border-line p-0.5" title={`${c.item.detail}${c.item.pending ? ' (pending)' : ''}`}>
                          <div
                            className={cx(
                              'ft-calbar ft-homechip ft-homechip--people flex h-[22px] items-center overflow-hidden rounded-md border px-1.5',
                              c.item.pending ? 'border-dashed border-warn' : 'border-transparent bg-accent-soft',
                            )}
                          >
                            <span className={cx('truncate text-[12px] font-semibold text-ink', c.span < 3 && 'sr-only')}>
                              Out{c.item.pending ? ' (pending)' : ''}
                              <span className="sr-only">, {c.item.detail}</span>
                            </span>
                          </div>
                        </td>
                      ) : c.away ? (
                        <td key={c.from} colSpan={c.span} className="ft-calteam__away border-l border-line bg-surface-3" title="Not on the team then">
                          <span className="sr-only">Not on the team then</span>
                        </td>
                      ) : (
                        <td key={c.from} className={shade(c.from)} />
                      ),
                    )}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className="h-10 border-t-2 border-line-strong">
              <th scope="row" className={cx(name, 'text-[13.5px] font-bold text-ink')}>
                People out
              </th>
              {days.map((d) => {
                const n = new Set(itemsOn(items, d, off).filter((i) => i.kind === 'timeoff').map((i) => i.personId)).size
                return (
                  <td key={d} className={cx('num border-l border-line text-center text-[13px] font-bold text-ink', !isWeekday(d) ? 'ft-calday--off bg-surface-2' : off.has(d) && 'ft-calday--holiday ft-hatch')}>
                    {n || <span className="sr-only">0</span>}
                  </td>
                )
              })}
            </tr>
          </tfoot>
        </table>
      </div>
      {events.length > 0 && (
        <section aria-labelledby="calendar-events" className="ft-panel rounded-2xl border border-line bg-surface">
          <div className="p-5">
            <h3 id="calendar-events" className="text-[17px] leading-tight font-bold text-ink">
              {plural(events.length, 'date')} in {title}
            </h3>
            <ul className="mt-2 grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
              {events.map((i) => {
                const body = (
                  <>
                    <Swatch section={i.section} holiday={i.kind === 'holiday'} className="mt-1" />
                    <span className="num w-[50px] shrink-0 font-semibold">{fmtShort(i.from)}</span>
                    <span className="min-w-0">{i.title}</span>
                  </>
                )
                return (
                  <li key={i.key} className="text-[14px] text-ink">
                    {i.href ? (
                      <a href={i.href} className="flex min-h-9 items-start gap-2 py-1.5 hover:underline">
                        {body}
                      </a>
                    ) : (
                      <div className="flex min-h-9 items-start gap-2 py-1.5">{body}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        </section>
      )}
    </div>
  )
}
