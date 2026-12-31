import { produce } from 'immer'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { inboxItems } from '@/domain/inbox'
import type { DB, Viewer } from '@/domain/types'
import { setClockOverride } from '@/lib/dates'
import { useDB } from '@/store/db'
import { boardCalendar, boardRows, calendarStart, headcountGlance, homeBoard, itemCount, outLines, payrollGlance, privateKind, sectionFor, transitions, whenText } from './board'

// The sample as seeded, on its own story date (docs/SAMPLE.md).
const FRI = '2026-10-09'

beforeAll(() => setClockOverride(FRI))
afterAll(() => setClockOverride(null))

const sample = (): DB => useDB.getState().db
const admin = (db: DB): Viewer => ({ role: 'admin', person: db.people[0], personId: db.people[0].id })
describe('home board', () => {
  it('puts every inbox item in exactly one row', () => {
    const db = sample()
    const items = inboxItems(db, admin(db), FRI)
    expect(items.length).toBeGreaterThan(5)
    const board = homeBoard(db, items, FRI)
    const rows = [board.first, ...Object.values(board.sections)].flat()
    expect(itemCount(rows)).toBe(items.length)
    expect(rows.flatMap((r) => r.items.map((i) => i.key)).sort()).toEqual(items.map((i) => i.key).sort())
  })

  it("leads with overdue legal deadlines only, yours before other people's", () => {
    const db = sample()
    const { first } = homeBoard(db, inboxItems(db, admin(db), FRI), FRI)
    const items = first.flatMap((r) => r.items)
    expect(items.every((i) => i.statutory && i.group === 'overdue')).toBe(true)
    const waits = items.map((i) => i.waitingOn)
    expect(waits).toEqual([...waits].sort((a, b) => Number(a === 'them') - Number(b === 'them')))
  })

  it('never names a person on a private row, and never changes a record from one', () => {
    const db = sample()
    // Look a long way ahead so the leave, exit and training tasks all show up.
    const items = inboxItems(db, admin(db), FRI, { horizonDays: 200 })
    const rows = boardRows(db, items, FRI).filter((r) => r.isPrivate)
    expect(rows.length).toBeGreaterThan(0)
    const names = [...db.people, ...db.contractors.map((c) => ({ firstName: c.name.split(' ')[0], lastName: c.name.split(' ')[1] ?? '' }))].flatMap((p) => [p.firstName, p.lastName]).filter(Boolean)
    for (const r of rows) {
      expect(names.filter((n) => `${r.title} ${r.when}`.includes(n))).toEqual([])
      expect(r.button).toBe('Open')
      expect(r.action === 'list' || r.action.kind === 'navigate').toBe(true)
    }
  })

  it('counts private items of one kind together and opens the list for them', () => {
    const db = sample()
    const one = inboxItems(db, admin(db), FRI, { horizonDays: 200 }).find((i) => privateKind(db, i, FRI))
    expect(one).toBeDefined()
    const two = [one!, { ...one!, key: `${one!.key}-again` }]
    const rows = boardRows(db, two, FRI)
    expect(rows).toHaveLength(1)
    expect(rows[0].title).toMatch(/^2 /)
    expect(rows[0].action).toBe('list')
  })

  it('shows no money anywhere', () => {
    const db = sample()
    const items = inboxItems(db, admin(db), FRI)
    const board = homeBoard(db, items, FRI)
    const cal = boardCalendar(db, admin(db), items, FRI)
    const words = JSON.stringify([
      [board.first, ...Object.values(board.sections)].flat().map((r) => [r.title, r.when, r.button]),
      cal.days.map((d) => d.entries.map((e) => e.text)),
      cal.comingUp.map((e) => e.text),
      headcountGlance(db, FRI),
    ])
    expect(words).not.toMatch(/\$\s?\d/)
  })

  it('says when a row is due', () => {
    const db = sample()
    const [item] = inboxItems(db, admin(db), FRI)
    const at = (dueOn: string | undefined, statutory = false) => whenText({ ...item, kind: 'task', chip: undefined, group: 'this_week', dueOn, statutory }, FRI)
    expect(at('2026-10-08')).toBe('Overdue 1 day')
    expect(at('2026-09-30')).toBe('Overdue 9 days')
    expect(at(FRI)).toBe('Due today')
    expect(at('2026-10-14')).toBe('Due Oct 14')
    expect(at('2026-10-14', true)).toBe('Due Oct 14, legal deadline')
    expect(at(undefined)).toBe('No due date')
  })

  it('sends legal steps and offers to their page instead of ticking them off unread', () => {
    const db = sample()
    const [item] = inboxItems(db, admin(db), FRI)
    const row = (kind: 'rule' | 'offer_approval') => boardRows(db, [{ ...item, kind, refs: {} }], FRI)[0]
    expect(row('rule')).toMatchObject({ button: 'Open', action: { kind: 'navigate' } })
    expect(row('offer_approval')).toMatchObject({ button: 'Review', action: { kind: 'navigate' } })
    expect(sectionFor(db, { ...item, kind: 'offer_approval' })).toBe('hiring')
    expect(sectionFor(db, { ...item, kind: 'payrun' })).toBe('comp')
  })
})

describe('home board figures', () => {
  it('names people who are joining and only counts people who are leaving', () => {
    const base = sample()
    const who = base.checklists.find((c) => c.kind === 'onboarding')!
    const db = produce(base, (d) => {
      const c = d.checklists.find((x) => x.id === who.id)!
      c.kind = 'offboarding'
      c.anchorDate = '2026-10-30'
      c.completedOn = undefined
    })
    const leaving = transitions(db, admin(db), FRI).find((t) => t.key === who.id)
    expect(leaving).toMatchObject({ label: '1 leaving, Oct 30', joining: false })
  })

  it('reads payroll from the inbox, so the two agree on what is still to run', () => {
    const db = sample()
    const items = inboxItems(db, admin(db), FRI)
    const run = payrollGlance(db, items, FRI)
    expect(run?.toRun).toBe(items.some((i) => i.key === `payrun:${run!.period.start}`))
    const payrun = (start: string) => [{ ...items[0], kind: 'payrun' as const, key: `payrun:${start}` }]
    expect(payrollGlance(db, payrun(run!.period.start), FRI)?.toRun).toBe(true)
    // Submitted, and the inbox is on to a later run: nothing to run before this payday.
    expect(payrollGlance(db, payrun('2026-10-16'), FRI)?.toRun).toBe(false)
    expect(payrollGlance(db, [], FRI)?.toRun).toBe(false)
    expect(run!.period.cutoff <= run!.period.payday).toBe(true)
  })
})

describe('home board calendar', () => {
  it('starts on Monday, and on the coming Monday at a weekend', () => {
    expect(calendarStart('2026-10-09')).toBe('2026-10-05')
    expect(calendarStart('2026-10-05')).toBe('2026-10-05')
    expect(calendarStart('2026-10-10')).toBe('2026-10-12')
    expect(calendarStart('2026-10-11')).toBe('2026-10-12')
  })

  it('shows ten weekdays, then what comes after them in date order', () => {
    const db = sample()
    const cal = boardCalendar(db, admin(db), inboxItems(db, admin(db), FRI), FRI)
    expect(cal.days).toHaveLength(10)
    expect(cal.days[0].date).toBe('2026-10-05')
    expect(cal.days[9].date).toBe('2026-10-16')
    const later = cal.comingUp.map((e) => e.date)
    expect(later.every((d) => d > '2026-10-16')).toBe(true)
    expect(later).toEqual([...later].sort())
  })

  it('reads a protected leave the same as a day off', () => {
    const db = sample()
    const leave = db.leaveCases[0]
    const line = outLines(db, leave.startDate, leave.startDate).find((o) => o.personId === leave.personId)
    expect(line).toBeDefined()
    expect(Object.keys(line!).sort()).toEqual(['from', 'name', 'pending', 'personId', 'to'])
  })
})
