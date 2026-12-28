// The new Home layout (docs/SPEC.md, Home, New layout), an opt-in trial of Admin's Home picked in the
// Display menu: Do first (overdue legal deadlines), four sections (Compliance, Hiring, People,
// Compensation) and a two-week calendar. It shows the same inbox items as the current Home, in fewer
// words; "See all" opens the full list with snoozes, notes and law links. Data comes from board.ts.
//
// Like the current Home, it responds to the page's own width (container queries), not the viewport.
import { type ReactNode, useId, useMemo, useState } from 'react'
import { links } from '@/app/router'
import type { InboxItem } from '@/domain/inbox'
import type { Viewer } from '@/domain/types'
import { addDays, fmtDay, fmtShort, type ISODate } from '@/lib/dates'
import { plural } from '@/lib/format'
import { useDB } from '@/store/db'
import { Badge, buttonClass, Button, cx, focusPageStart, Icon, type IconName, Meter, PageHeader, Sheet } from '@/ui'
import {
  type Board,
  boardCalendar,
  type BoardCalendar,
  type BoardRow,
  type BoardSection,
  headcountGlance,
  homeBoard,
  itemCount,
  outLines,
  payrollGlance,
  transitions,
} from './board'
import { type CopyFallback, CopyFallbackModal, InboxView, runAction } from './Inbox'

const SECTIONS: Record<BoardSection, { title: string; icon: IconName; href: string }> = {
  compliance: { title: 'Compliance', icon: 'shield-check', href: links.compliance() },
  hiring: { title: 'Hiring', icon: 'briefcase', href: links.hiring() },
  people: { title: 'People', icon: 'users', href: links.people() },
  comp: { title: 'Compensation', icon: 'coins', href: links.comp() },
}

/** Which items the full list shows: every one, or one section's. */
type ListScope = { title: string; keys: string[] } | null

type RowTools = { act: (row: BoardRow) => void }

function RowButton({ row, primary, tools }: { row: BoardRow; primary?: boolean; tools: RowTools }) {
  const name = `${row.button}: ${row.title}, ${row.when}`
  const variant = primary ? 'primary' : 'secondary'
  if (row.action !== 'list' && row.action.kind === 'navigate') {
    return (
      <a href={row.action.href} aria-label={name} className={cx(buttonClass(variant, 'md'), 'shrink-0')}>
        {row.button}
      </a>
    )
  }
  return (
    <Button variant={variant} aria-label={name} className="shrink-0" onClick={() => tools.act(row)}>
      {row.button}
    </Button>
  )
}

function Row({ row, primary, tools }: { row: BoardRow; primary?: boolean; tools: RowTools }) {
  return (
    <li className="ft-homerow flex min-h-[62px] items-center justify-between gap-3 border-b border-line py-2 last:border-b-0">
      <span className="min-w-0">
        <span className="block text-[15px] leading-snug font-semibold text-ink">{row.title}</span>
        <span className={cx('block text-[13.5px]', row.overdue ? 'ft-homerow__late font-semibold text-bad' : 'text-ink-2')}>{row.when}</span>
      </span>
      <RowButton row={row} primary={primary} tools={tools} />
    </li>
  )
}

function Rows({ rows, tools, primaryFirst }: { rows: BoardRow[]; tools: RowTools; primaryFirst?: boolean }) {
  return (
    <ul>
      {rows.map((r, i) => (
        <Row key={r.key} row={r} tools={tools} primary={primaryFirst && i === 0} />
      ))}
    </ul>
  )
}

/** A titled part of a section. */
function Part({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx('min-w-0', className)}>
      <h3 className="ft-homepart text-[13.5px] font-semibold text-ink-2">{title}</h3>
      {children}
    </div>
  )
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="py-2 text-[14px] text-ink-2">{children}</p>
}

/** Two parts side by side once the section itself is wide enough. */
function Parts({ children }: { children: ReactNode }) {
  return <div className="grid gap-x-8 gap-y-4 @[480px]:grid-cols-2">{children}</div>
}

function SectionCard({ id, rows, more, onAll, children }: { id: BoardSection; rows: BoardRow[]; /** Some of this section's work is in Do first. */ more?: boolean; onAll: () => void; children: ReactNode }) {
  const s = SECTIONS[id]
  const headId = useId()
  const total = itemCount(rows)
  const late = itemCount(rows.filter((r) => r.overdue))
  return (
    <section aria-labelledby={headId} className={cx('ft-panel ft-homecard', `ft-homecard--${id}`, 'min-w-0 rounded-2xl border border-line bg-surface')}>
      <div className="@container p-5">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <Icon name={s.icon} size={22} className="ft-homecard__icon mt-1 shrink-0 text-ink-2" />
            <div className="min-w-0">
              <h2 id={headId} className="text-[21px] leading-tight font-bold text-ink">
                <a href={s.href} className="hover:underline">
                  {s.title}
                </a>
              </h2>
              <p className={cx('text-[14px] font-semibold', late ? 'ft-homerow__late text-bad' : 'text-ink-2')}>
                {total === 0 ? (more ? 'Nothing else open' : 'Nothing open') : `${late ? `${late} overdue, ` : ''}${total} ${more ? 'more open' : 'open'}`}
              </p>
            </div>
          </div>
          {total > 0 && (
            <button
              type="button"
              onClick={onAll}
              aria-label={`See all ${total} in ${s.title}`}
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-2 text-[14.5px] font-semibold text-ink underline underline-offset-2 hover:no-underline"
            >
              See all {total}
            </button>
          )}
        </div>
        {children}
      </div>
    </section>
  )
}

function DoFirst({ rows, tools, onAll }: { rows: BoardRow[]; tools: RowTools; onAll: () => void }) {
  const headId = useId()
  const count = itemCount(rows)
  if (!count) return null
  return (
    <section aria-labelledby={headId} className="ft-panel ft-dofirst rounded-2xl border border-line bg-surface">
      <div className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 id={headId} className="text-[21px] leading-tight font-bold text-ink">
            Do first
          </h2>
          <p className="ft-dofirst__count inline-flex items-center gap-1.5 text-[14.5px] font-semibold text-bad">
            <Icon name="alert" size={16} />
            {count === 1 ? '1 legal deadline is overdue' : `${count} legal deadlines are overdue`}
          </p>
        </div>
        <ul className="grid gap-3 @[860px]:grid-cols-3">
          {rows.slice(0, 3).map((r, i) => (
            <li key={r.key} className={cx('ft-dofirst__item flex items-center justify-between gap-3 rounded-xl border border-line-strong px-4 py-3', i === 0 && 'ft-dofirst__item--first')}>
              <span className="min-w-0">
                <span className="block text-[15.5px] leading-snug font-semibold">{r.title}</span>
                <span className="block text-[13.5px]">{r.when}</span>
              </span>
              <RowButton row={r} primary={i === 0} tools={tools} />
            </li>
          ))}
        </ul>
        {rows.length > 3 && (
          <button type="button" onClick={onAll} className="mt-2 inline-flex min-h-11 items-center px-1 text-[14.5px] font-semibold underline underline-offset-2 hover:no-underline">
            See all {count}
          </button>
        )}
      </div>
    </section>
  )
}

/** Splits a section's rows into its two parts, up to `cap` each. */
function split(rows: BoardRow[], inFirst: (r: BoardRow) => boolean, cap: number): [BoardRow[], BoardRow[]] {
  return [rows.filter(inFirst).slice(0, cap), rows.filter((r) => !inFirst(r)).slice(0, cap)]
}

function ComplianceBody({ rows, tools }: { rows: BoardRow[]; tools: RowTools }) {
  const [people, other] = split(rows, (r) => ['task', 'task_group', 'training'].includes(r.items[0].kind), 3)
  return (
    <Parts>
      <Part title="New-hire paperwork">{people.length ? <Rows rows={people} tools={tools} primaryFirst /> : <Quiet>All signed and filed.</Quiet>}</Part>
      <Part title="Also due">{other.length ? <Rows rows={other} tools={tools} /> : <Quiet>Nothing else is due.</Quiet>}</Part>
    </Parts>
  )
}

function HiringBody({ rows, tools, viewer, date }: { rows: BoardRow[]; tools: RowTools; viewer: Viewer; date: ISODate }) {
  const db = useDB((s) => s.db)
  const [setup, candidates] = split(rows, (r) => r.items[0].kind === 'task' || r.items[0].kind === 'task_group', 2)
  const moves = useMemo(() => transitions(db, viewer, date).slice(0, 3), [db, viewer, date])
  return (
    <>
      <Parts>
        <Part title="Laptops and accounts">{setup.length ? <Rows rows={setup} tools={tools} primaryFirst /> : <Quiet>Everyone is set up.</Quiet>}</Part>
        <Part title="Candidates">{candidates.length ? <Rows rows={candidates} tools={tools} /> : <Quiet>No one is waiting on you.</Quiet>}</Part>
      </Parts>
      {moves.length > 0 && (
        <Part title="Joining and leaving" className="mt-4 border-t border-line pt-4">
          <ul className="mt-1 grid gap-x-6 gap-y-1 @[480px]:grid-cols-3">
            {moves.map((m) => (
              <li key={m.key}>
                <a href={m.href} className="block py-1.5 hover:underline">
                  <span className="mb-1.5 flex flex-wrap justify-between gap-x-2 text-[14px] text-ink">
                    <span className="font-semibold">{m.label}</span>
                    <span className="num">
                      {m.done} of {m.total}
                    </span>
                  </span>
                  <Meter value={m.done} max={Math.max(1, m.total)} label={`${m.label}: ${m.done} of ${m.total} ${m.joining ? 'tasks before the start' : 'exit tasks'} done`} />
                </a>
              </li>
            ))}
          </ul>
        </Part>
      )}
    </>
  )
}

function PeopleBody({ rows, tools, date }: { rows: BoardRow[]; tools: RowTools; date: ISODate }) {
  const db = useDB((s) => s.db)
  const [requests, other] = split(rows, (r) => r.items[0].kind === 'timeoff', 3)
  const { out, next } = useMemo(() => {
    const lines = outLines(db, date, addDays(date, 30)).filter((o) => !o.pending)
    return { out: lines.filter((o) => o.from <= date), next: lines.find((o) => o.from > date) }
  }, [db, date])
  return (
    <>
      <Parts>
        <Part title="Pending requests">{requests.length ? <Rows rows={requests} tools={tools} primaryFirst /> : <Quiet>No requests to answer.</Quiet>}</Part>
        <Part title="Also open">{other.length ? <Rows rows={other} tools={tools} /> : <Quiet>Nothing else is open.</Quiet>}</Part>
      </Parts>
      <Part title="Out of office" className="mt-4 border-t border-line pt-4">
        <p className="mt-1 text-[15px] text-ink">
          {out.length === 0 ? 'Nobody is out today.' : out.map((o) => `${o.name}${o.to > date ? `, through ${fmtShort(o.to)}` : ''}`).join('; ')}
          {out.length === 0 && next && ` Next is ${next.name}, ${next.from === next.to ? fmtShort(next.from) : `${fmtShort(next.from)} to ${fmtShort(next.to)}`}.`}
        </p>
      </Part>
    </>
  )
}

function HeadcountDots({ now, starting, target }: { now: number; starting: number; target: number }) {
  const total = Math.max(target, now + starting)
  if (total > 40) return null
  return (
    <div role="img" aria-label={`${now} people now, ${starting} starting soon, ${total} planned`} className="mt-2 grid max-w-[300px] grid-cols-10 gap-1.5">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cx('ft-homedot aspect-square rounded-full border-2', i < now ? 'border-accent bg-accent' : i < now + starting ? 'border-accent' : 'border-line-strong border-dashed')}
        />
      ))}
    </div>
  )
}

function CompBody({ rows, items, tools, date }: { rows: BoardRow[]; items: InboxItem[]; tools: RowTools; date: ISODate }) {
  const db = useDB((s) => s.db)
  const head = useMemo(() => headcountGlance(db, date), [db, date])
  const pay = useMemo(() => payrollGlance(db, items, date), [db, items, date])
  // Payroll has its own part, so it is not listed twice.
  const todo = rows.filter((r) => r.items[0].kind !== 'payrun').slice(0, 2)
  return (
    <>
      <Parts>
        <Part title="Headcount plan">
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-ink">
            <span className="num text-[32px] leading-none font-bold">{head.now}</span>
            <span className="text-[15px] font-semibold">{head.target ? `people now, ${head.target.value} by ${fmtShort(head.target.date)}` : 'people now'}</span>
          </p>
          <HeadcountDots now={head.now} starting={head.starting} target={head.target?.value ?? head.now} />
          <p className="mt-2 text-[13.5px] text-ink-2">{head.text}</p>
        </Part>
        {pay && (
          <Part title="Next payroll">
            <div className="mt-1 flex items-center justify-between gap-3">
              <p className="flex flex-wrap items-baseline gap-x-2 text-ink">
                <span className="text-[26px] leading-tight font-bold">{fmtShort(pay.toRun ? pay.period.cutoff : pay.period.payday)}</span>
                <span className="text-[15px] font-semibold">{pay.toRun ? 'to run it' : 'is payday'}</span>
              </p>
              <a href={links.payRun(pay.period.start)} aria-label="Open the pay run" className={cx(buttonClass(pay.toRun ? 'primary' : 'secondary', 'md'), 'shrink-0')}>
                Open
              </a>
            </div>
            <dl className="mt-2 text-[14px]">
              <div className="flex justify-between gap-2 border-t border-line py-2">
                <dt className="text-ink-2">Payday</dt>
                <dd className="font-semibold text-ink">{fmtShort(pay.period.payday)}</dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-line py-2">
                <dt className="text-ink-2">Pay period</dt>
                <dd className="font-semibold text-ink">
                  {fmtShort(pay.period.start)} to {fmtShort(pay.period.end)}
                </dd>
              </div>
            </dl>
          </Part>
        )}
      </Parts>
      {todo.length > 0 && (
        <Part title="To do" className="mt-3 border-t border-line pt-4">
          <Rows rows={todo} tools={tools} />
        </Part>
      )}
    </>
  )
}

const SWATCH: Record<BoardSection, string> = { compliance: 'bg-[var(--cat-4)]', hiring: 'bg-[var(--cat-1)]', people: 'bg-[var(--cat-2)]', comp: 'bg-[var(--cat-3)]' }

function Swatch({ section }: { section: BoardSection }) {
  return <span aria-hidden className={cx('ft-homeswatch', `ft-homeswatch--${section}`, SWATCH[section], 'inline-block h-3 w-3 shrink-0 rounded-sm')} />
}

const DAY_CAP = 3

function CalendarCard({ calendar, date }: { calendar: BoardCalendar; date: ISODate }) {
  const headId = useId()
  const [more, setMore] = useState<Record<string, boolean>>({})
  return (
    <section aria-labelledby={headId} className="ft-panel ft-homecal rounded-2xl border border-line bg-surface">
      <div className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
          <h2 id={headId} className="text-[21px] leading-tight font-bold text-ink">
            Calendar
          </h2>
          <ul aria-label="Colors" className="flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] text-ink-2">
            {(Object.keys(SECTIONS) as BoardSection[]).map((s) => (
              <li key={s} className="inline-flex items-center gap-1.5">
                <Swatch section={s} />
                {SECTIONS[s].title}
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-6 @[1020px]:grid-cols-[minmax(0,1fr)_minmax(280px,340px)]">
          {/* Five columns when there is room; on a phone, a list of the days that have something on. */}
          <ol aria-label="The next two weeks" className="ft-homecal__days grid content-start border-t border-line @[700px]:grid-cols-5 @[700px]:border-l">
            {calendar.days.map((d) => {
              const isToday = d.date === date
              const empty = !d.entries.length && !d.holiday && !isToday
              const shown = more[d.date] ? d.entries : d.entries.slice(0, DAY_CAP)
              const hidden = d.entries.length - shown.length
              return (
                <li
                  key={d.date}
                  aria-current={isToday ? 'date' : undefined}
                  className={cx(
                    'min-w-0 border-b border-line px-1 py-2 @[700px]:min-h-[132px] @[700px]:border-r @[700px]:px-2',
                    empty && 'hidden @[700px]:block',
                    d.holiday && 'ft-homecal__holiday bg-surface-2',
                  )}
                >
                  <p className={cx('mb-1.5 text-[13.5px]', d.past ? 'text-ink-3' : 'text-ink')}>
                    <span className={cx('font-semibold', isToday && 'ft-homecal__today rounded-md bg-ink px-1.5 py-0.5 text-paper')}>
                      {fmtDay(d.date)}
                      {isToday && <span className="@[700px]:sr-only"> today</span>}
                    </span>
                    {d.holiday && <span className="block pt-0.5 text-[13px] text-ink-2">{d.holiday}</span>}
                  </p>
                  <ul className="flex flex-col gap-1">
                    {shown.map((e) => (
                      <li key={e.key}>
                        <a
                          href={e.href}
                          className={cx('ft-homechip', `ft-homechip--${e.section}`, 'flex min-h-8 items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 text-[13px] leading-tight font-semibold text-ink hover:underline')}
                        >
                          <Swatch section={e.section} />
                          <span className="min-w-0">
                            {e.text}
                            {e.pending && <span className="font-normal"> (pending)</span>}
                            <span className="sr-only">, {SECTIONS[e.section].title}</span>
                          </span>
                        </a>
                      </li>
                    ))}
                    {hidden > 0 && (
                      <li>
                        <button
                          type="button"
                          onClick={() => setMore((m) => ({ ...m, [d.date]: true }))}
                          className="inline-flex min-h-8 items-center rounded-md px-2 text-[13px] font-semibold text-ink-2 underline underline-offset-2 hover:no-underline"
                        >
                          {hidden} more<span className="sr-only"> on {fmtDay(d.date)}</span>
                        </button>
                      </li>
                    )}
                  </ul>
                </li>
              )
            })}
          </ol>
          <div className="min-w-0">
            <h3 className="text-[14px] font-bold text-ink">Coming up</h3>
            {calendar.comingUp.length === 0 ? (
              <Quiet>Nothing on the books yet.</Quiet>
            ) : (
              <ul className="mt-1">
                {calendar.comingUp.map((e) => (
                  <li key={e.key} className="border-b border-line last:border-b-0">
                    <a href={e.href} className="flex min-h-11 items-center gap-2.5 py-1.5 text-[14px] text-ink hover:underline">
                      <span className="num w-[52px] shrink-0 font-semibold">{fmtShort(e.date)}</span>
                      <Swatch section={e.section} />
                      <span className="min-w-0 flex-1">{e.text}</span>
                      {e.pending && <Badge tone="warn">Pending</Badge>}
                      {e.statutory && <Badge tone="bad">Legal</Badge>}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

function greeting(hour: number): string {
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

export function NewHome({ items, date, viewer }: { items: InboxItem[]; date: ISODate; viewer: Viewer }) {
  const db = useDB((s) => s.db)
  const board: Board = useMemo(() => homeBoard(db, items, date), [db, items, date])
  const calendar = useMemo(() => boardCalendar(db, viewer, items, date), [db, viewer, items, date])
  const [list, setList] = useState<ListScope>(null)
  const [fallback, setFallback] = useState<CopyFallback>(null)

  const showList = (title: string, rows: BoardRow[]) => setList({ title, keys: rows.flatMap((r) => r.items.map((i) => i.key)) })
  const tools: RowTools = {
    act: (row) => {
      if (row.action === 'list') showList(row.title, [row])
      else {
        const { action } = row
        void runAction(action, viewer, setFallback).then((gone) => {
          // The finished row takes its button with it: keep keyboard focus on the page, not on <body>.
          if (gone) requestAnimationFrame(() => document.activeElement === document.body && focusPageStart())
        })
      }
    },
  }
  const { first, sections } = board
  const you = items.filter((i) => i.waitingOn === 'you').length
  const name = viewer.person?.preferredName || viewer.person?.firstName
  const hello = greeting(new Date().getHours())
  const card = (id: BoardSection, body: ReactNode) => (
    <SectionCard id={id} rows={sections[id]} more={id === 'compliance' && first.length > 0} onAll={() => showList(SECTIONS[id].title, sections[id])}>
      {body}
    </SectionCard>
  )
  const listed = list ? items.filter((i) => list.keys.includes(i.key)) : []

  return (
    <div className="ft-newhome @container">
      <PageHeader
        eyebrow={fmtDay(date)}
        title={name ? `${hello}, ${name}` : hello}
        subtitle={items.length ? `${plural(items.length, 'thing')} open: ${you} waiting on you, ${items.length - you} on others` : 'Nothing is open. Nice work.'}
        actions={
          items.length ? (
            <Button icon="inbox" onClick={() => setList({ title: 'Everything open', keys: items.map((i) => i.key) })}>
              See everything
            </Button>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-4">
        <DoFirst rows={first} tools={tools} onAll={() => showList('Do first', first)} />
        <div className="grid gap-4 @[900px]:grid-cols-2">
          {card('compliance', <ComplianceBody rows={sections.compliance} tools={tools} />)}
          {card('hiring', <HiringBody rows={sections.hiring} tools={tools} viewer={viewer} date={date} />)}
          {card('people', <PeopleBody rows={sections.people} tools={tools} date={date} />)}
          {card('comp', <CompBody rows={sections.comp} items={items} tools={tools} date={date} />)}
        </div>
        <CalendarCard calendar={calendar} date={date} />
      </div>
      <Sheet open={!!list} onClose={() => setList(null)} title={list?.title ?? ''} subtitle="Act here, snooze, or open the record. Every change can be undone." width={680}>
        <InboxView items={listed} date={date} viewer={viewer} showFilter={false} emptyBody="Everything on this list is done." />
      </Sheet>
      <CopyFallbackModal fallback={fallback} onClose={() => setFallback(null)} />
    </div>
  )
}
