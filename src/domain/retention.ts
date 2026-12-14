// Retention, turnover and absence for the People > Retention tab (Admin view).
// Company totals only: no names, and absence never says which kind of time off it was, so a small team
// cannot work out who was sick or on leave. Rates show only when the group they divide by has at least
// MIN_RATE_N people (ARCHITECTURE.md, Design rules: "show a rate only when n >= 5").
import { headcountOn, isEmployedOn } from '@/domain/people'
import { workdayList } from '@/domain/timeoff'
import type { DB, Person, SeparationType, TimeOffKind } from '@/domain/types'
import { addDays, addMonths, daysBetween, type ISODate } from '@/lib/dates'

/** The smallest group a rate is shown for. */
export const MIN_RATE_N = 5

const r1 = (n: number) => Math.round(n * 10) / 10

// ---------------------------------------------------------------------------------------------
// Turnover
// ---------------------------------------------------------------------------------------------

export type ExitKind = 'voluntary' | 'involuntary' | 'unrecorded'

/** A resignation is voluntary; a termination, layoff or ended contract is involuntary. */
export function exitKind(type: SeparationType | undefined): ExitKind {
  if (!type) return 'unrecorded'
  return type === 'resigned_notice' || type === 'resigned_no_notice' ? 'voluntary' : 'involuntary'
}

/**
 * True for a hire offboarded before their start date: they never worked a day, so they are not an exit
 * (the same rule as lifecycle.ts closeForExit, the compliance engine and the inbox).
 */
export function neverStarted(p: Pick<Person, 'startDate' | 'endDate'>): boolean {
  return !!p.endDate && p.endDate < p.startDate
}

/** Employees whose last day falls from `from` to `to`, inclusive. Hires who never started are left out. */
export function exitsBetween(db: DB, from: ISODate, to: ISODate) {
  return db.people.filter((p) => p.endDate && !neverStarted(p) && p.endDate >= from && p.endDate <= to)
}

/** Mean daily headcount from `from` to `to`, inclusive. */
export function averageHeadcount(db: DB, from: ISODate, to: ISODate): number {
  const days = daysBetween(from, to) + 1
  if (days <= 0) return 0
  let sum = 0
  for (let d = from; d <= to; d = addDays(d, 1)) sum += headcountOn(db, d)
  return sum / days
}

export type RateFigure = {
  /** The count on top of the rate (exits, people still here). */
  count: number
  /** The group the rate divides by. */
  base: number
  /** A whole percent, or null when the base is under MIN_RATE_N. */
  pct: number | null
}

function rate(count: number, base: number): RateFigure {
  // Under the cutoff the shown base stays under it too (4.96 shows as 4.9, never 5), so the card never says
  // "average headcount 5" next to "a rate shows once the group is at least 5 people".
  const shown = base >= MIN_RATE_N ? r1(base) : Math.min(r1(base), MIN_RATE_N - 0.1)
  return { count, base: shown, pct: base >= MIN_RATE_N ? Math.round((count / base) * 100) : null }
}

/** Exits in the 12 months up to `date`, over the average headcount of those months. */
export function turnover12(db: DB, date: ISODate): RateFigure & { voluntary: number; involuntary: number } {
  const from = addDays(addMonths(date, -12), 1)
  const exits = exitsBetween(db, from, date)
  const voluntary = exits.filter((p) => exitKind(p.separation?.type) === 'voluntary').length
  return { ...rate(exits.length, averageHeadcount(db, from, date)), voluntary, involuntary: exits.length - voluntary }
}

/** The first day of the calendar quarter holding `d`. */
export function quarterStart(d: ISODate): ISODate {
  return `${d.slice(0, 4)}-${String(Math.floor((Number(d.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`
}

/** "Q3 2026" for any date in that quarter. */
export function quarterLabel(d: ISODate): string {
  return `Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1} ${d.slice(0, 4)}`
}

export type QuarterExits = { key: string; label: string; start: ISODate; end: ISODate } & Record<ExitKind, number>

/** Exits per calendar quarter: up to the last `count` quarters through the one holding `date`, none before the first hire. */
export function exitsByQuarter(db: DB, date: ISODate, count = 8): QuarterExits[] {
  const first = db.people.reduce<ISODate | null>((m, p) => (m === null || p.startDate < m ? p.startDate : m), null)
  if (!first || first > date) return []
  const out: QuarterExits[] = []
  let start = quarterStart(date)
  const firstQuarter = quarterStart(first)
  while (out.length < count && start >= firstQuarter) {
    const end = addDays(addMonths(start, 3), -1)
    const q = Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1
    const row: QuarterExits = { key: `${start.slice(0, 4)}-q${q}`, label: `Q${q} ${start.slice(0, 4)}`, start, end, voluntary: 0, involuntary: 0, unrecorded: 0 }
    for (const p of exitsBetween(db, start, end < date ? end : date)) row[exitKind(p.separation?.type)]++
    out.unshift(row)
    start = addMonths(start, -3)
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Retention and tenure
// ---------------------------------------------------------------------------------------------

/** Of the people employed 12 months before `date`, how many are still employed on `date`. */
export function retention12(db: DB, date: ISODate): RateFigure {
  const then = addMonths(date, -12)
  const base = db.people.filter((p) => isEmployedOn(p, then))
  return rate(base.filter((p) => isEmployedOn(p, date)).length, base.length)
}

/** Average months since the start date across people employed on `date`. */
export function averageTenureMonths(db: DB, date: ISODate): { n: number; months: number } {
  const here = db.people.filter((p) => isEmployedOn(p, date))
  if (here.length === 0) return { n: 0, months: 0 }
  const days = here.reduce((s, p) => s + daysBetween(p.startDate, date), 0)
  return { n: here.length, months: r1(days / here.length / (365.25 / 12)) }
}

// ---------------------------------------------------------------------------------------------
// Absence
// ---------------------------------------------------------------------------------------------

export type AbsenceBucket = 'planned' | 'other'

/** Vacation is planned; every other kind is "other" and is never named on the tab. */
export function absenceBucket(kind: TimeOffKind): AbsenceBucket {
  return kind === 'vacation' || kind === 'flexible_vacation' ? 'planned' : 'other'
}

export type AbsenceMonth = {
  /** First day of the month. */
  month: ISODate
  planned: number
  other: number
  /** Workdays people were employed that month (the rate's base). */
  available: number
}

/**
 * Workdays off from approved time off in each of the `count` whole months before the month of `date`.
 * A half-day request counts its last workday as half. Protected leave cases are left out: they show on
 * the Time off tab, and a month total would point at the one person on leave.
 */
export function absenceByMonth(db: DB, date: ISODate, count = 6): AbsenceMonth[] {
  const kindOf = new Map(db.timeOffPolicies.map((p) => [p.id, p.kind]))
  const thisMonth: ISODate = `${date.slice(0, 7)}-01`
  const out: AbsenceMonth[] = []
  for (let i = count; i >= 1; i--) {
    const month = addMonths(thisMonth, -i)
    const end = addDays(addMonths(month, 1), -1)
    const days = workdayList(month, end, db.holidays)
    const row: AbsenceMonth = { month, planned: 0, other: 0, available: 0 }
    for (const d of days) row.available += db.people.filter((p) => isEmployedOn(p, d)).length
    for (const r of db.timeOffRequests) {
      if (r.status !== 'approved' || r.endDate < month || r.startDate > end) continue
      const kind = kindOf.get(r.policyId)
      if (!kind) continue
      const person = db.people.find((p) => p.id === r.personId)
      if (!person) continue
      const off = days.filter((d) => d >= r.startDate && d <= r.endDate && isEmployedOn(person, d))
      let n = off.length
      if (r.partial && off.includes(r.endDate)) n -= 0.5
      row[absenceBucket(kind)] += n
    }
    row.planned = r1(row.planned)
    row.other = r1(row.other)
    out.push(row)
  }
  return out
}

/** Days off over workdays available across the months, with the average headcount as the rate's base. */
export function absenceRate(months: AbsenceMonth[], averageHeads: number): { days: number; available: number; pct: number | null } {
  const days = r1(months.reduce((s, m) => s + m.planned + m.other, 0))
  const available = months.reduce((s, m) => s + m.available, 0)
  const pct = available > 0 && averageHeads >= MIN_RATE_N ? r1((days / available) * 100) : null
  return { days, available, pct }
}
