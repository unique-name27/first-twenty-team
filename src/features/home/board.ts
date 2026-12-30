// Admin's Home data (docs/SPEC.md, Home): which section each inbox item belongs to,
// a short glanceable row for it, the legal items to do first, the headcount and payroll figures, and a
// two-week calendar. Pure: the date and the viewer are parameters. Items still come from
// src/domain/inbox.ts, so Home and the full list always show the same work.
//
// Home is often open on a shared screen, so a row that would say something private about a named person
// (a required harassment training, a leave notice, a contractor's status, someone leaving) shows a count
// and opens the record instead. This is about what a passer-by reads, not access control.
import { type InboxAction, type InboxItem, possessive } from '@/domain/inbox'
import { nextPayPeriod, type PayPeriod } from '@/domain/payrun'
import { firstName, getPerson, headcountOn, incomingOn } from '@/domain/people'
import { headcountProjection, plannedHiresBy } from '@/domain/plan'
import { whoIsOut } from '@/domain/timeoff'
import type { DB, ID, Viewer } from '@/domain/types'
import { checklistStats, shortTaskLabel } from '@/features/people/helpers'
import { addDays, daysBetween, fmtShort, type ISODate, parseDate } from '@/lib/dates'
import { links } from '@/app/router'
import { weekEvents } from './thisWeek'

// ---------------------------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------------------------

export type BoardSection = 'compliance' | 'hiring' | 'people' | 'comp'

function taskOf(db: DB, item: InboxItem) {
  const checklist = db.checklists.find((c) => c.id === item.refs.checklistId)
  return { checklist, task: checklist?.tasks.find((t) => t.id === item.refs.taskId) }
}

/** The section an item belongs to. Every kind lands somewhere, so no item can go missing. */
export function sectionFor(db: DB, item: InboxItem): BoardSection {
  switch (item.kind) {
    case 'candidates':
    case 'scorecard':
    case 'scorecards_team':
    case 'offer_approval':
    case 'offer_waiting':
    case 'offer_changes':
    case 'offer_send':
    case 'offer_expiring':
    case 'requisition':
    case 'requisition_waiting':
      return 'hiring'
    case 'timeoff':
    case 'leave_notice':
    case 'ab5':
    case 'acks':
    case 'ack':
    case 'unlock':
    case 'graduation':
      return 'people'
    case 'grants':
    case 'bands':
    case 'payrun':
    case 'payrun_unmarked':
      return 'comp'
    case 'task':
    case 'task_group': {
      if (item.statutory || item.refs.trainingKind) return 'compliance'
      const { checklist } = taskOf(db, item)
      return checklist?.kind === 'onboarding' || checklist?.kind === 'offboarding' ? 'hiring' : 'people'
    }
    default:
      return 'compliance'
  }
}

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

export type BoardRow = {
  /** The items this row stands for: one, or several private ones shown as a count. */
  items: InboxItem[]
  key: string
  title: string
  /** When it is due, in a few words. */
  when: string
  overdue: boolean
  /** True when names are left out. Its button opens the record, never changes it unseen. */
  isPrivate: boolean
  button: string
  /** 'list' opens the full task list (several items, or a sheet only the list can show). */
  action: InboxAction | 'list'
}

/** 'Overdue 9 days', 'Due today', 'Due Jan 4', or the item's own chip. */
export function whenText(item: InboxItem, date: ISODate): string {
  if (item.dueOn && item.dueOn < date) {
    const n = daysBetween(item.dueOn, date)
    return `Overdue ${n} ${n === 1 ? 'day' : 'days'}`
  }
  if (item.dueOn === date) return 'Due today'
  if (item.dueOn) return `Due ${fmtShort(item.dueOn)}${item.statutory ? ', legal deadline' : ''}`
  if (item.group === 'overdue') return 'Overdue'
  if (item.kind === 'acks') return /(\d+ acknowledgements? missing)$/.exec(item.title)?.[1] ?? 'Some missing'
  return item.chip ?? 'No due date'
}

type PrivateKind = 'training' | 'notice' | 'contract' | 'leaving'

const PRIVATE_WORDS: Record<PrivateKind, [one: string, many: string]> = {
  training: ['1 required training', 'required trainings'],
  notice: ['1 notice to send', 'notices to send'],
  contract: ['1 contract to review', 'contracts to review'],
  leaving: ['1 exit task', 'exit tasks'],
}

/** Why an item's name stays off Home, or null when it is everyday work (a laptop, a day off). */
export function privateKind(db: DB, item: InboxItem, date: ISODate): PrivateKind | null {
  if (item.refs.trainingKind?.startsWith('harassment')) return 'training'
  if (item.kind === 'leave_notice') return 'notice'
  if (item.kind === 'ab5') return 'contract'
  if (item.kind === 'task' || item.kind === 'task_group') {
    const { checklist } = taskOf(db, item)
    if (checklist?.kind === 'leave') return 'notice'
    // Someone still here who is leaving: the team may not know yet. After the last day it is no secret.
    if (checklist?.kind === 'offboarding' && checklist.anchorDate >= date) return 'leaving'
  }
  return null
}

const TASK_TITLES: Record<string, (who: string) => string> = {
  'on-de34': (who) => `Report ${who} as a new hire`,
  'on-laptop': (who) => `Order ${possessive(who)} laptop`,
  'off-equipment': (who) => `Get ${possessive(who)} laptop back`,
}

/** Short names for the rules that ask for a step, by rule id. The full sentence and its law link are in the list. */
const RULE_TITLES: Record<string, string> = {
  wvpp: 'Workplace violence plan',
  'first-visa-sponsorship': 'Post the visa notice',
  'stay-or-pay-ban': 'Bonus payback terms',
}

/** A few words for an item; its full sentence is one click away in the task list. */
function shortTitle(db: DB, item: InboxItem): string {
  const person = getPerson(db, item.refs.personId)
  const who = person ? firstName(person) : ''
  const job = db.jobs.find((j) => j.id === item.refs.jobId)
  const candidate = db.candidates.find((c) => c.id === item.refs.candidateId)
  switch (item.kind) {
    case 'task': {
      const { task } = taskOf(db, item)
      if (!who || !task) return item.title
      const own = task.templateTaskId ? TASK_TITLES[task.templateTaskId] : undefined
      return own ? own(who) : `${possessive(who)} ${shortTaskLabel(task)}`
    }
    case 'task_group':
      return who ? `${possessive(who)} first-day paperwork` : item.title
    case 'timeoff':
      return who ? `${possessive(who)} time off` : item.title
    case 'candidates':
      return job ? `Stuck: ${job.title}` : item.title
    case 'scorecards_team':
      return 'Scorecards owed by the team'
    case 'offer_approval':
      return candidate ? `${possessive(candidate.firstName)} offer to approve` : item.title
    case 'grants': {
      const n = item.refs.grantIds?.length ?? 1
      return `Send ${n} ${n === 1 ? 'grant' : 'grants'} to the board`
    }
    case 'payrun':
      return 'Run payroll'
    case 'acks':
      return `${db.policies.find((p) => p.id === item.refs.policyId)?.title ?? 'Policy'} sign-offs`
    case 'rule':
      return RULE_TITLES[item.refs.ruleId ?? ''] ?? item.title
    case 'threshold': {
      const n = /(\d+)\+ employer/.exec(item.title)?.[1]
      return n ? `Get ready for ${n} people` : item.title
    }
    default:
      return item.title
  }
}

const SHORT_LABELS: Record<string, string> = {
  'Copy reminder': 'Remind',
  'Copy nudge': 'Nudge',
  'Copy consent table': 'Copy',
  'Open pay run prep': 'Open',
  'Open checklist': 'Open',
  'See what changes': 'See',
  'Mark ordered': 'Ordered',
  'Review and convert': 'Review',
}

/** What a row's one button does. Changes run from Home only when the row says who they are for. */
function rowAction(item: InboxItem): { button: string; action: InboxAction | 'list' } {
  const open = (label = 'Open'): { button: string; action: InboxAction } => ({ button: label, action: { kind: 'navigate', label: item.primary.label, href: item.href } })
  // A rule step and an offer need reading before anyone says they are done.
  if (item.kind === 'rule') return open()
  if (item.kind === 'offer_approval') return open('Review')
  if (item.primary.kind === 'sheet') return { button: 'Open', action: 'list' }
  const label = item.primary.label
  return { button: SHORT_LABELS[label] ?? (label.startsWith('Sweep') ? 'Sweep' : label), action: item.primary }
}

const RANK: Record<InboxItem['group'], number> = { overdue: 0, this_week: 1, coming_up: 2 }

/** Rows for a set of items, soonest first. Private items of one kind share one counted row. */
export function boardRows(db: DB, items: InboxItem[], date: ISODate): BoardRow[] {
  const sorted = [...items].sort((a, b) => RANK[a.group] - RANK[b.group])
  const rows: BoardRow[] = []
  const counted = new Map<PrivateKind, BoardRow>()
  for (const item of sorted) {
    const kind = privateKind(db, item, date)
    const seen = kind ? counted.get(kind) : undefined
    if (kind && seen) {
      seen.items.push(item)
      seen.title = `${seen.items.length} ${PRIVATE_WORDS[kind][1]}`
      seen.action = 'list'
      continue
    }
    const row: BoardRow = {
      items: [item],
      key: item.key,
      title: kind ? PRIVATE_WORDS[kind][0] : shortTitle(db, item),
      when: whenText(item, date),
      overdue: item.group === 'overdue',
      isPrivate: !!kind,
      ...(kind ? { button: 'Open', action: { kind: 'navigate' as const, label: 'Open', href: item.href } } : rowAction(item)),
    }
    if (kind) counted.set(kind, row)
    rows.push(row)
  }
  return rows
}

export type Board = {
  /** Legal deadlines that are already overdue. */
  first: BoardRow[]
  sections: Record<BoardSection, BoardRow[]>
}

/** Splits the inbox into Do first and the four sections. Every item is in exactly one row. */
export function homeBoard(db: DB, items: InboxItem[], date: ISODate): Board {
  const isFirst = (i: InboxItem) => i.statutory && i.group === 'overdue'
  const rest = items.filter((i) => !isFirst(i))
  const of = (s: BoardSection) => boardRows(db, rest.filter((i) => sectionFor(db, i) === s), date)
  // What you can finish yourself comes before what waits on someone else.
  const first = items.filter(isFirst).sort((a, b) => Number(a.waitingOn === 'them') - Number(b.waitingOn === 'them'))
  return {
    first: boardRows(db, first, date),
    sections: { compliance: of('compliance'), hiring: of('hiring'), people: of('people'), comp: of('comp') },
  }
}

/** How many items a list of rows stands for (a counted row holds several). */
export function itemCount(rows: BoardRow[]): number {
  return rows.reduce((n, r) => n + r.items.length, 0)
}

// ---------------------------------------------------------------------------------------------
// Joining and leaving, headcount, payroll
// ---------------------------------------------------------------------------------------------

export type Transition = { key: string; label: string; joining: boolean; done: number; total: number; href: string }

/** People about to start (by first name) and about to leave (never named here), with checklist progress. */
export function transitions(db: DB, viewer: Viewer, date: ISODate): Transition[] {
  return db.checklists
    .filter((c) => !c.completedOn && (c.kind === 'onboarding' || c.kind === 'offboarding') && c.anchorDate >= date)
    .sort((a, b) => a.anchorDate.localeCompare(b.anchorDate))
    .flatMap((c) => {
      const person = getPerson(db, c.personId)
      const { tasks } = checklistStats(viewer, db, c, date)
      if (!person || !tasks.length) return []
      const joining = c.kind === 'onboarding'
      // Before a start, what matters is the work due before day one.
      const counted = tasks.filter((t) => t.status !== 'not_applicable' && (!joining || t.dueOn < c.anchorDate))
      const label = joining ? `${firstName(person)}, ${fmtShort(c.anchorDate)}` : `1 leaving, ${fmtShort(c.anchorDate)}`
      return [{ key: c.id, label, joining, done: counted.filter((t) => t.status === 'done').length, total: counted.length, href: links.checklist(c.id) }]
    })
}

export type HeadcountGlance = {
  now: number
  /** The next quarter end where the plan differs from today, if there is one. */
  target?: { value: number; date: ISODate }
  starting: number
  /** '2 starting, 1 leaving, 4 still to hire' */
  text: string
}

export function headcountGlance(db: DB, date: ISODate): HeadcountGlance {
  const now = headcountOn(db, date)
  const next = headcountProjection(db, date).targets.find((t) => t.value !== now)
  const by = next?.date ?? addDays(date, 90)
  const starting = incomingOn(db, date).filter((p) => p.startDate <= by).length
  const leaving = db.people.filter((p) => p.startDate <= date && p.endDate && p.endDate >= date && p.endDate <= by).length
  const toHire = next ? plannedHiresBy(db, date, by) : 0
  const parts = [starting && `${starting} starting`, leaving && `${leaving} leaving`, toHire && `${toHire} still to hire`].filter(Boolean)
  return { now, target: next && { value: next.value, date: next.date }, starting, text: parts.join(', ') || 'No changes planned' }
}

export function payrollGlance(db: DB, items: InboxItem[], date: ISODate): { period: PayPeriod; toRun: boolean } | null {
  const period = nextPayPeriod(db, date)
  if (!period) return null
  // The inbox knows whether this run is still to do. Once it is submitted the inbox moves on to the next one,
  // so the item has to be for this period.
  return { period, toRun: items.some((i) => i.key === `payrun:${period.start}`) }
}

// ---------------------------------------------------------------------------------------------
// Out of office and the two-week calendar
// ---------------------------------------------------------------------------------------------

export type OutLine = { personId: ID; name: string; from: ISODate; to: ISODate; pending: boolean }

/** Who is out in the range, by first name. Never the reason: a leave reads the same as a day off. */
export function outLines(db: DB, from: ISODate, to: ISODate): OutLine[] {
  return whoIsOut(db, from, to).flatMap((e) => {
    const p = getPerson(db, e.personId)
    return p ? [{ personId: p.id, name: firstName(p), from: e.from, to: e.to, pending: e.status === 'pending' }] : []
  })
}

export type CalendarEntry = { key: string; section: BoardSection; text: string; href?: string; pending?: boolean }
export type CalendarDay = { date: ISODate; past: boolean; holiday?: string; entries: CalendarEntry[] }
export type ComingUp = CalendarEntry & { date: ISODate; statutory?: boolean }
export type BoardCalendar = { days: CalendarDay[]; comingUp: ComingUp[] }

/** Monday of the working week to show first: this week, or next week on a Saturday or Sunday. */
export function calendarStart(date: ISODate): ISODate {
  const day = parseDate(date).getDay()
  if (day === 0) return addDays(date, 1)
  if (day === 6) return addDays(date, 2)
  return addDays(date, 1 - day)
}

type DatedEntry = CalendarEntry & { date: ISODate; statutory?: boolean; milestone?: boolean }

function datedEntries(db: DB, viewer: Viewer, items: InboxItem[], date: ISODate, from: ISODate, to: ISODate): DatedEntry[] {
  const out: DatedEntry[] = []
  const interviews = new Map<ISODate, Array<{ text: string; time?: string; href?: string }>>()
  for (const e of weekEvents(db, viewer, from, to)) {
    const person = getPerson(db, e.personId)
    const who = person ? firstName(person) : ''
    const key = `${e.kind}-${e.date}-${e.personId ?? e.text}`
    if (e.kind === 'interview') interviews.set(e.date, [...(interviews.get(e.date) ?? []), e])
    else if (e.kind === 'start') out.push({ key, date: e.date, section: 'hiring', text: `${who} starts`, href: e.href, milestone: true })
    else if (e.kind === 'offer') out.push({ key, date: e.date, section: 'hiring', text: e.text, href: e.href, milestone: true })
    else if (e.kind === 'anniversary') out.push({ key, date: e.date, section: 'people', text: `${who}: work anniversary`, href: e.href })
    else if (e.kind === 'deadline' && !e.personId) {
      // "Form I-9 for every employee: due for Lucas Ferreira" reads better the short way round.
      const [rule, forWhom] = e.text.split(': due for ')
      const text = forWhom ? `${rule.replace(/ for every employee.*| and .*| at hire.*/, '')}: ${forWhom.split(' ')[0]}` : e.text.replace(/ \(send .*\)$/, '')
      out.push({ key, date: e.date, section: 'compliance', text, href: e.href, statutory: e.statutory, milestone: true })
    }
  }
  for (const [day, list] of interviews) {
    const one = list.length === 1 ? list[0] : undefined
    out.push({
      key: `interviews-${day}`,
      date: day,
      section: 'hiring',
      text: one ? `Interview, ${(one.time ?? '').replace(/ \(.*$/, '')}` : `${list.length} interviews`,
      href: one?.href ?? links.hiring('candidates'),
    })
  }
  for (const p of db.people) {
    if (p.endDate && p.endDate >= date && p.endDate >= from && p.endDate <= to) {
      out.push({ key: `leaving-${p.id}`, date: p.endDate, section: 'hiring', text: '1 person leaving', href: links.people('checklists'), milestone: true })
    }
  }
  // Tasks with a date, in the same words as the rows. Legal deadlines above already cover the statutory ones.
  for (const row of boardRows(db, items.filter((i) => !i.statutory && i.dueOn && i.dueOn >= date), date)) {
    const [item] = row.items
    if (!item.dueOn || item.dueOn < from || item.dueOn > to || item.kind === 'threshold') continue
    out.push({ key: `item-${row.key}`, date: item.dueOn, section: sectionFor(db, item), text: row.title, href: item.href })
  }
  const pay = nextPayPeriod(db, date)
  if (pay && pay.payday >= from && pay.payday <= to) out.push({ key: `payday-${pay.payday}`, date: pay.payday, section: 'comp', text: 'Payday', href: links.payRun(pay.start) })
  return out
}

/** Ten weekdays from calendarStart, then what comes after them in the next 45 days. */
export function boardCalendar(db: DB, viewer: Viewer, items: InboxItem[], date: ISODate): BoardCalendar {
  const start = calendarStart(date)
  const end = addDays(start, 11)
  const last = addDays(date, 45)
  const holidays = new Map(db.holidays.map((h) => [h.date, h.name]))
  const all = datedEntries(db, viewer, items, date, start, last > end ? last : end)
  const out = outLines(db, start, last > end ? last : end)
  const days: CalendarDay[] = []
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const day = parseDate(d).getDay()
    if (day === 0 || day === 6) continue
    const holiday = holidays.get(d)
    const away: CalendarEntry[] = holiday
      ? []
      : out.filter((o) => o.from <= d && o.to >= d).map((o) => ({ key: `out-${o.personId}`, section: 'people', text: `${o.name} out`, href: links.people('timeoff'), pending: o.pending }))
    days.push({ date: d, past: d < date, holiday, entries: [...away, ...all.filter((e) => e.date === d)] })
  }
  const comingUp: ComingUp[] = [
    ...all.filter((e) => e.date > end && e.date <= last && e.milestone),
    ...out
      .filter((o) => o.from > end && o.from <= last)
      .map((o): ComingUp => ({ key: `out-${o.personId}-${o.from}`, date: o.from, section: 'people', text: `${o.name} out`, href: links.people('timeoff'), pending: o.pending })),
  ].sort((a, b) => a.date.localeCompare(b.date))
  return { days, comingUp: comingUp.slice(0, 7) }
}
