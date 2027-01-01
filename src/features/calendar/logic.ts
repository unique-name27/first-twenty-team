// What the Calendar page shows (docs/SPEC.md, Calendar): one list of dated items from the app's own records,
// and the shapes its Month, Team and List views draw. Pure: the date range and the viewer are parameters.
//
// Scoping comes from the helpers it reads: weekEvents (interviews, deadlines and vesting by role) and
// entryView (who may see a pending request). On top of that, the calendar is often open on a shared screen, so
// it never gives a reason for a leave or a private absence, and never names who a leave notice, a
// harassment training or an exit is about. The record behind the link does.
import { inboxItems } from '@/domain/inbox'
import { payCalendar } from '@/domain/payrun'
import { fullName, getPerson } from '@/domain/people'
import { whoIsOut } from '@/domain/timeoff'
import type { DB, ID, Person, Viewer } from '@/domain/types'
import { boardRows, type BoardSection, sectionFor } from '@/features/home/board'
import { weekEvents } from '@/features/home/thisWeek'
import { entryView, shortRange, weekMonday } from '@/features/timeoff/logic'
import { addDays, type ISODate, isWeekday } from '@/lib/dates'
import { buildICS } from '@/lib/ics'
import { links } from '@/app/router'

export type CalendarKind = 'timeoff' | 'holiday' | 'start' | 'interview' | 'deadline' | 'payroll' | 'task' | 'milestone' | 'mine'

/** The filters, in the order they show. Color follows the four sections, the same as on Home. */
export const KINDS: Array<{ kind: CalendarKind; label: string; section: BoardSection | null }> = [
  { kind: 'timeoff', label: 'Time off', section: 'people' },
  { kind: 'holiday', label: 'Holidays', section: null },
  { kind: 'start', label: 'Starts', section: 'hiring' },
  { kind: 'interview', label: 'Interviews', section: 'hiring' },
  { kind: 'deadline', label: 'Deadlines', section: 'compliance' },
  { kind: 'payroll', label: 'Payroll', section: 'comp' },
  { kind: 'task', label: 'Tasks', section: null },
  { kind: 'milestone', label: 'Milestones', section: 'people' },
  // Brought in from a file, on this browser only (mine.ts).
  { kind: 'mine', label: 'My events', section: null },
]

export type CalendarItem = {
  key: string
  kind: CalendarKind
  section: BoardSection | null
  from: ISODate
  /** Last day, for time off and a person's own events. The same as `from` for everything else. */
  to: ISODate
  title: string
  /** A few words for a day cell. */
  short: string
  /** 'Vacation, Dec 28 to Jan 1' or an interview's time. */
  detail?: string
  href?: string
  pending?: boolean
  statutory?: boolean
  personId?: ID
  /** Start and end of an interview, for an exported file. */
  start?: string
  end?: string
}

/** Deadlines that would say something private about a named person: what to show instead. */
export function plainDeadline(text: string): string {
  if (/harassment/i.test(text)) return 'Required training due'
  // Reverification points at someone's work authorization.
  if (/reverify/i.test(text)) return 'Form I-9 to reverify'
  if (/leave/i.test(text) && !/survivors/i.test(text)) return 'Leave paperwork due'
  if (/final pay|separation|exit|cobra/i.test(text)) return 'Exit paperwork due'
  return text
}

/** A deadline in a few words, for a day cell. The full title is in the day's own list. */
export function shortDeadline(text: string): string {
  if (/survivors/i.test(text)) return 'Survivors leave notice'
  if (/law changes/i.test(text)) return 'Review law changes'
  const security = /^(\S+).*: security awareness/i.exec(text)
  if (security) return `${security[1]}: security training`
  const [rule, who] = text.split(': due for ')
  if (who) return `${rule.replace(/ for every employee.*| and .*| at hire.*/, '')}: ${who.split(' ')[0]}`
  return text
    .replace(/^Required training/, 'Training')
    .replace(/^Quarterly access/, 'Access')
    .replace(/ paperwork/, ' papers')
    .replace(/ \([^)]*\)$/, '')
}

/** Which training a deadline or a task is about, so one training kept in two places shows once. */
function trainingOf(text: string): 'harassment' | 'security' | 'wvpp' | null {
  if (/harassment/i.test(text)) return 'harassment'
  if (/security.awareness/i.test(text)) return 'security'
  return /workplace violence|wvpp/i.test(text) ? 'wvpp' : null
}

function nameShort(p: Person): string {
  return p.preferredName || p.firstName
}

function workdayIn(from: ISODate, to: ISODate, holidays: ReadonlySet<ISODate>): boolean {
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWeekday(d) && !holidays.has(d)) return true
  return false
}

function outItems(db: DB, viewer: Viewer, from: ISODate, to: ISODate): CalendarItem[] {
  const holidays = new Set(db.holidays.map((h) => h.date))
  return whoIsOut(db, from, to).flatMap((e, i): CalendarItem[] => {
    const p = getPerson(db, e.personId)
    const v = entryView(db, viewer, e)
    if (!p || !v.visible) return []
    // Entirely on weekends and company holidays: nobody is missing.
    if (!workdayIn(e.from, e.to, holidays)) return []
    // Only a vacation says what it is. Sick time, bereavement and protected leave all read "Out".
    const what = v.detail && (e.kind === 'vacation' || e.kind === 'flexible_vacation') ? 'Vacation' : 'Out'
    return [
      {
        key: `out-${e.requestId ?? e.leaveCaseId ?? i}`,
        kind: 'timeoff',
        section: 'people',
        from: e.from,
        to: e.to,
        title: `${fullName(p)} out`,
        short: nameShort(p),
        detail: `${what}, ${shortRange(e.from, e.to)}`,
        href: v.detail ? links.person(p.id, 'timeoff') : links.person(p.id),
        pending: v.pending,
        personId: p.id,
      },
    ]
  })
}

/** Every dated item from `from` to `to` the viewer may see, in date order. */
export function calendarItems(db: DB, viewer: Viewer, date: ISODate, from: ISODate, to: ISODate): CalendarItem[] {
  const out = outItems(db, viewer, from, to)
  const add = (i: Omit<CalendarItem, 'to'>) => out.push({ ...i, to: i.from })
  const admin = viewer.role === 'admin'

  const events = weekEvents(db, viewer, from, to)
  const clock = new Map<string, string>()
  // Each person's own training deadlines. The same training can also be a rule's ('due for <name>') and a checklist task.
  const covered = new Set(events.flatMap((e) => (e.kind === 'deadline' && e.personId && trainingOf(e.text) ? [`${e.date}|${e.personId}|${trainingOf(e.text)}`] : [])))
  const isCovered = (day: ISODate, people: ID[], text: string) => people.length > 0 && people.every((id) => covered.has(`${day}|${id}|${trainingOf(text)}`))

  for (const e of events) {
    const p = getPerson(db, e.personId)
    const base = { key: `${e.kind}-${e.date}-${e.personId ?? ''}-${e.text}`, from: e.date, href: e.href, personId: e.personId }
    if (e.at) clock.set(base.key, e.at)
    const interview = e.kind === 'interview' && e.at ? db.interviews.find((i) => i.startsAt === e.at && i.status === 'scheduled') : undefined
    switch (e.kind) {
      case 'start':
        add({ ...base, kind: 'start', section: 'hiring', title: p ? `${fullName(p)} starts` : e.text, short: p ? `${nameShort(p)} starts` : e.text, detail: p?.title })
        break
      case 'interview':
        add({ ...base, kind: 'interview', section: 'hiring', title: e.text, short: `${(e.time ?? '').replace(/ PT.*$/, '')} ${e.text.split(' ')[0]}`.trim(), detail: e.time, start: e.at, end: e.at && new Date(Date.parse(e.at) + (interview?.durationMin ?? 60) * 60_000).toISOString() })
        break
      case 'offer':
        add({ ...base, kind: 'interview', section: 'hiring', title: e.text, short: 'Offer expires' })
        break
      case 'deadline': {
        const named = db.people.filter((q) => e.text.includes(fullName(q))).map((q) => q.id)
        if (!e.personId && isCovered(e.date, named, e.text)) break
        const text = plainDeadline(e.text)
        add({ ...base, kind: 'deadline', section: 'compliance', title: text, short: shortDeadline(text), statutory: e.statutory })
        break
      }
      case 'cliff':
        add({ ...base, kind: 'milestone', section: 'people', title: e.text.replace(/:$/, ''), short: p ? `${nameShort(p)}: vesting` : 'Vesting' })
        break
      case 'anniversary':
        add({ ...base, kind: 'milestone', section: 'people', title: e.text, short: p ? `${nameShort(p)}: ${/(\d+ years?)/.exec(e.text)?.[1] ?? 'anniversary'}` : e.text })
        break
      case 'holiday':
        add({ ...base, kind: 'holiday', section: null, title: e.text.replace(/^Holiday: /, ''), short: e.text.replace(/^Holiday: /, ''), detail: 'Company holiday' })
        break
      // Leave dates are already the bar of the person who is out.
      case 'leave':
        break
    }
  }

  if (admin) {
    for (const p of db.people) {
      if (!p.endDate || p.endDate < date || p.endDate < from || p.endDate > to) continue
      add({ key: `last-${p.id}`, kind: 'start', section: 'hiring', from: p.endDate, title: '1 person leaving: last day', short: '1 leaving', href: links.people('checklists') })
    }
    // A payday can fall after its period ends, so look a little wider and keep what lands in range.
    for (const pay of payCalendar(db, addDays(from, -31), addDays(to, 31))) {
      if (pay.payday < date) continue
      const href = links.payRun(pay.start)
      const period = `For ${shortRange(pay.start, pay.end)}`
      if (pay.cutoff >= from && pay.cutoff <= to && pay.cutoff >= date) add({ key: `cutoff-${pay.start}`, kind: 'payroll', section: 'comp', from: pay.cutoff, title: 'Run payroll', short: 'Run payroll', detail: period, href })
      if (pay.payday >= from && pay.payday <= to) add({ key: `payday-${pay.start}`, kind: 'payroll', section: 'comp', from: pay.payday, title: 'Payday', short: 'Payday', detail: period, href })
    }
    // Checklist tasks and other inbox work with a date still to come. Legal deadlines are listed above.
    const horizonDays = Math.max(0, Math.round((Date.parse(to) - Date.parse(date)) / 86_400_000))
    const dated = inboxItems(db, viewer, date, { horizonDays }).filter(
      (i) => !i.statutory && i.dueOn && i.dueOn >= date && i.dueOn >= from && i.dueOn <= to && !['payrun', 'threshold', 'timeoff'].includes(i.kind) && !(i.refs.trainingKind && i.refs.personId && isCovered(i.dueOn, [i.refs.personId], i.refs.trainingKind)),
    )
    for (const row of boardRows(db, dated, date)) {
      const [item] = row.items
      if (item.dueOn) add({ key: `task-${row.key}`, kind: 'task', section: sectionFor(db, item), from: item.dueOn, title: row.title, short: row.title, href: item.href })
    }
  }

  const order = KINDS.map((k) => k.kind)
  // Interviews go by the clock, not by how their time is written ('11:00 AM' sorts before '9:30 AM').
  const at = (i: CalendarItem) => clock.get(i.key) ?? ''
  return out.sort((a, b) => a.from.localeCompare(b.from) || order.indexOf(a.kind) - order.indexOf(b.kind) || at(a).localeCompare(at(b)) || a.title.localeCompare(b.title))
}

/** What is on for one day. Nobody is "out" on a weekend or a company holiday. */
export function itemsOn(items: CalendarItem[], day: ISODate, holidays: ReadonlySet<ISODate>): CalendarItem[] {
  const off = !isWeekday(day) || holidays.has(day)
  return items.filter((i) => i.from <= day && i.to >= day && !(off && i.kind === 'timeoff'))
}

/** The next few things to start after a day. Time off already under way is on that day's own list. */
export function comingUp(items: CalendarItem[], after: ISODate, off: ReadonlySet<CalendarKind>, limit = 6): CalendarItem[] {
  return items.filter((i) => i.from > after && !off.has(i.kind)).slice(0, limit)
}

// ---------------------------------------------------------------------------------------------
// Month: time off as bars across the days
// ---------------------------------------------------------------------------------------------

export type Bar = { item: CalendarItem; lane: number; /** 0 (Monday) to 6. */ start: number; end: number; continuesBefore: boolean; continuesAfter: boolean }

/** Bars for one week, each in the first free lane, so two people out on the same day never overlap. */
export function weekBars(items: CalendarItem[], week: ISODate[]): Bar[] {
  const [first, last] = [week[0], week[week.length - 1]]
  const lanes: number[] = []
  return items
    .filter((i) => i.kind === 'timeoff' && i.from <= last && i.to >= first)
    .sort((a, b) => a.from.localeCompare(b.from) || b.to.localeCompare(a.to))
    .map((item) => {
      const start = Math.max(0, week.indexOf(item.from))
      const end = item.to > last ? week.length - 1 : week.indexOf(item.to)
      let lane = lanes.findIndex((busyTo) => busyTo < start)
      if (lane < 0) lane = lanes.length
      lanes[lane] = end
      return { item, lane, start, end, continuesBefore: item.from < first, continuesAfter: item.to > last }
    })
}

// ---------------------------------------------------------------------------------------------
// Team: a row per person
// ---------------------------------------------------------------------------------------------

export type TeamCell = { from: ISODate; span: number; item?: CalendarItem; /** Before a start date or after a last day. */ away?: boolean }
export type TeamRow = { person: Person; cells: TeamCell[] }
export type TeamGroup = { id: string; name: string; rows: TeamRow[] }

/**
 * One person's days as runs: out, not on the team, or here. A last day still to come is not drawn: the team
 * may not know yet.
 */
export function teamCells(person: Person, items: CalendarItem[], days: ISODate[], date: ISODate): TeamCell[] {
  const mine = items.filter((i) => i.kind === 'timeoff' && i.personId === person.id)
  const cells: TeamCell[] = []
  for (const d of days) {
    const away = d < person.startDate || (!!person.endDate && person.endDate < date && d > person.endDate)
    const item = away ? undefined : mine.find((i) => i.from <= d && i.to >= d)
    const prev = cells[cells.length - 1]
    if (prev && ((item && prev.item === item) || (away && prev.away))) prev.span += 1
    else cells.push({ from: d, span: 1, item, away: away || undefined })
  }
  return cells
}

/** Everyone on the team at some point in the range, grouped by team in the company's own order. */
export function teamGroups(db: DB, items: CalendarItem[], days: ISODate[], date: ISODate): TeamGroup[] {
  const [first, last] = [days[0], days[days.length - 1]]
  const people = db.people.filter((p) => p.startDate <= last && (!p.endDate || p.endDate >= first || p.endDate >= date)).sort((a, b) => a.hireNumber - b.hireNumber)
  const groups = db.departments.map((t) => ({ id: t.id, name: t.name, rows: people.filter((p) => p.departmentId === t.id).map((person) => ({ person, cells: teamCells(person, items, days, date) })) }))
  const rest = people.filter((p) => !db.departments.some((t) => t.id === p.departmentId))
  if (rest.length) groups.push({ id: 'none', name: 'No team', rows: rest.map((person) => ({ person, cells: teamCells(person, items, days, date) })) })
  return groups.filter((g) => g.rows.length)
}

// ---------------------------------------------------------------------------------------------
// List: day by day, grouped by week
// ---------------------------------------------------------------------------------------------

export type ListDay = { date: ISODate; items: CalendarItem[]; /** Someone listed on an earlier day who is still out. */ alsoOut: CalendarItem[] }
export type ListWeek = { monday: ISODate; days: ListDay[] }

/** Days with something on. A long absence is listed once, then named in one quiet line. */
export function listWeeks(items: CalendarItem[], from: ISODate, to: ISODate, holidays: ReadonlySet<ISODate>): ListWeek[] {
  const weeks: ListWeek[] = []
  const listed = new Set<string>()
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const on = itemsOn(items, d, holidays)
    const fresh = on.filter((i) => !listed.has(i.key))
    if (!fresh.length) continue
    for (const i of fresh) listed.add(i.key)
    const monday = weekMonday(d)
    if (weeks[weeks.length - 1]?.monday !== monday) weeks.push({ monday, days: [] })
    weeks[weeks.length - 1].days.push({ date: d, items: fresh, alsoOut: on.filter((i) => i.kind === 'timeoff' && !fresh.includes(i)) })
  }
  return weeks
}

// ---------------------------------------------------------------------------------------------
// Export: the same items as a calendar file
// ---------------------------------------------------------------------------------------------

/** A short, steady id, so importing a newer file updates a date. It holds no names, unlike the key. */
function uidOf(key: string): string {
  let h = 0xcbf29ce484222325n
  for (const c of key) h = ((h ^ BigInt(c.codePointAt(0)!)) * 0x100000001b3n) & 0xffffffffffffffffn
  return `cal-${h.toString(16).padStart(16, '0')}`
}

/**
 * The calendar as an .ics file. It leaves the app, so it says less than the page: time off is only 'out', never
 * a vacation or a reason. A person's own events are left out: they came from that calendar.
 */
export function exportICS(items: CalendarItem[], companyName: string): string {
  return buildICS(
    items
      .filter((i) => i.kind !== 'mine')
      .map((i) => ({
        uid: uidOf(i.key),
        title: `${i.title}${i.pending ? ' (pending)' : ''}`,
        ...(i.start ? { start: i.start, end: i.end } : { date: i.from, endDate: addDays(i.to, 1) }),
      })),
    `${companyName} calendar`,
  )
}
