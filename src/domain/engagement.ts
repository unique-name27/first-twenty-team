// People > Engagement (Admin view). Today it counts one thing the app already records: whether the 30- and
// 90-day check-ins from the onboarding checklist happened on time. It never rates or scores a person.
// No pulse surveys: docs/SPEC.md keeps engagement surveys and performance reviews under "Will not have"
// (product owner's decision, 2026-12-13), and anonymous answers would need results worked out on the server
// (roles are not enforced there yet).
import { quarterLabel, quarterStart } from '@/domain/retention'
import type { DB } from '@/domain/types'
import { addDays, addMonths, type ISODate } from '@/lib/dates'

/** Template tasks that are check-ins (src/domain/checklists/templates.ts). */
export const CHECK_IN_TASKS: ReadonlySet<string> = new Set(['on-checkin-30', 'on-checkin-90'])

export type CheckInCounts = {
  /** Done on or before the due date. */
  onTime: number
  /** Done after the due date. */
  late: number
  /** Still open past the due date. */
  overdue: number
}

export type CheckInQuarter = CheckInCounts & { key: string; label: string; start: ISODate; end: ISODate }

/** Check-ins due from `from` to `to` (and on or before `date`), counted by how they went. Not-applicable ones are left out. */
export function checkInCounts(db: DB, from: ISODate, to: ISODate, date: ISODate): CheckInCounts {
  const out: CheckInCounts = { onTime: 0, late: 0, overdue: 0 }
  const last = to < date ? to : date
  for (const c of db.checklists) {
    for (const t of c.tasks) {
      if (!t.templateTaskId || !CHECK_IN_TASKS.has(t.templateTaskId)) continue
      if (t.status === 'not_applicable' || t.dueOn < from || t.dueOn > last) continue
      if (t.status === 'done') {
        if (t.doneOn && t.doneOn > t.dueOn) out.late++
        else out.onTime++
      } else if (t.dueOn < date) out.overdue++
    }
  }
  return out
}

/** Check-ins per calendar quarter for the last `count` quarters through the one holding `date`. */
export function checkInsByQuarter(db: DB, date: ISODate, count = 4): CheckInQuarter[] {
  const out: CheckInQuarter[] = []
  let start = quarterStart(date)
  for (let i = 0; i < count; i++) {
    const end = addDays(addMonths(start, 3), -1)
    out.unshift({ key: start, label: quarterLabel(start), start, end, ...checkInCounts(db, start, end, date) })
    start = addMonths(start, -3)
  }
  return out
}

/** Check-ins due in the 6 months up to `date`. */
export function checkInsLast6Months(db: DB, date: ISODate): CheckInCounts & { total: number } {
  const c = checkInCounts(db, addDays(addMonths(date, -6), 1), date, date)
  return { ...c, total: c.onTime + c.late + c.overdue }
}
