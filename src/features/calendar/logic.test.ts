import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { DB, Person, Viewer } from '@/domain/types'
import { addDays, setClockOverride } from '@/lib/dates'
import { useDB } from '@/store/db'
import { type CalendarItem, calendarItems, comingUp, exportICS, itemsOn, listWeeks, plainDeadline, shortDeadline, teamCells, teamGroups, weekBars } from './logic'
import { bringIn, myItems } from './mine'

// The sample as seeded, on its own story date (docs/SAMPLE.md).
const FRI = '2026-10-09'
const FROM = '2026-09-28'
const TO = '2027-01-31'

beforeAll(() => setClockOverride(FRI))
afterAll(() => setClockOverride(null))

const sample = (): DB => useDB.getState().db
const as = (db: DB, role: Viewer['role']): Viewer => {
  const person = role === 'employee' ? db.people.find((p) => p.managerId && !db.people.some((q) => q.managerId === p.id))! : db.people[0]
  return { role, person, personId: person.id }
}
const out = (key: string, from: string, to: string, personId = key): CalendarItem => ({ key, kind: 'timeoff', section: 'people', from, to, title: key, short: key, personId })
const WEEK = Array.from({ length: 7 }, (_, i) => addDays('2026-10-05', i))
const NONE = new Set<string>()

describe('what the calendar says', () => {
  it('gives no reason for an absence other than a vacation', () => {
    const items = calendarItems(sample(), as(sample(), 'admin'), FRI, FROM, TO).filter((i) => i.kind === 'timeoff')
    expect(items.length).toBeGreaterThan(0)
    for (const i of items) {
      expect(i.detail).toMatch(/^(Vacation|Out), /)
      expect(i.title).toMatch(/ out$/)
    }
  })

  it('leaves the name off deadlines that say something private', () => {
    expect(plainDeadline('Leave designation notice for Lena Fischer due')).toBe('Leave paperwork due')
    expect(plainDeadline('Reverify I-9 work authorization for Lena Fischer')).not.toContain('Lena')
    expect(plainDeadline('Lena Fischer: harassment prevention training due')).toBe('Required training due')
    expect(plainDeadline('Final pay for Lena Fischer')).toBe('Exit paperwork due')
    expect(plainDeadline('Form I-9 for every employee: due for Ravi')).toContain('Ravi')
  })

  it('shows payroll, tasks and last days to Admin only', () => {
    const db = sample()
    const kinds = (role: Viewer['role']) => new Set(calendarItems(db, as(db, role), FRI, FROM, TO).map((i) => i.kind))
    expect(kinds('admin')).toContain('payroll')
    for (const role of ['manager', 'employee'] as const) {
      expect(kinds(role)).not.toContain('payroll')
      expect(kinds(role)).not.toContain('task')
    }
    const leaving = structuredClone(db)
    leaving.people[3].endDate = '2026-10-16'
    const last = (role: Viewer['role']) => calendarItems(leaving, as(leaving, role), FRI, FROM, TO).filter((i) => i.key.startsWith('last-'))
    expect(last('admin').map((i) => i.key)).toContain(`last-${leaving.people[3].id}`)
    expect(new Set(last('admin').map((i) => i.title))).toEqual(new Set(['1 person leaving: last day']))
    expect(last('manager')).toEqual([])
    expect(last('employee')).toEqual([])
  })

  it('lists a training once, wherever the app also keeps it', () => {
    const db = sample()
    // On this day Aisha's security training is both a deadline and a checklist task, and Hannah's training is a deadline twice.
    const items = calendarItems(db, as(db, 'admin'), '2026-12-01', '2026-12-01', '2026-12-31')
    expect(items.filter((i) => /security/i.test(i.title)).map((i) => i.title)).toEqual(['Aisha Bello: security awareness due'])
    expect(items.filter((i) => i.title === 'Required training due')).toHaveLength(1)
  })

  it('shortens long deadlines for a day cell', () => {
    expect(shortDeadline('Aisha Bello: security awareness due')).toBe('Aisha: security training')
    expect(shortDeadline('Form I-9 for every employee: due for Lucas Ferreira')).toBe('Form I-9: Lucas')
    expect(shortDeadline('Quarterly access review (SOC 2)')).toBe('Access review')
    expect(shortDeadline('Send the yearly survivors of violence leave notice (send it with the SB 294 notice)')).toBe('Survivors leave notice')
  })

  it('lists interviews by the clock', () => {
    const db = structuredClone(sample())
    const [a, b] = db.interviews
    // 11:00 AM and 9:30 AM Pacific.
    a.startsAt = '2026-10-14T18:00:00.000Z'
    b.startsAt = '2026-10-14T16:30:00.000Z'
    for (const i of [a, b]) i.status = 'scheduled'
    const times = calendarItems(db, as(db, 'admin'), FRI, '2026-10-14', '2026-10-14').filter((i) => i.kind === 'interview').map((i) => i.detail?.slice(0, 8))
    expect(times).toEqual(['9:30 AM ', '11:00 AM'])
  })

  it('stays in the range, in date order, with a key for each item', () => {
    const items = calendarItems(sample(), as(sample(), 'admin'), FRI, FROM, TO)
    expect(items.every((i) => i.from <= TO && i.to >= FROM)).toBe(true)
    expect(items.map((i) => i.from)).toEqual(items.map((i) => i.from).sort())
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length)
  })

  it('counts nobody as out on a weekend or a holiday', () => {
    const items = [out('a', '2026-10-08', '2026-10-13')]
    expect(itemsOn(items, '2026-10-09', NONE)).toHaveLength(1)
    expect(itemsOn(items, '2026-10-10', NONE)).toHaveLength(0)
    expect(itemsOn(items, '2026-10-12', new Set(['2026-10-12']))).toHaveLength(0)
  })
})

describe('coming up', () => {
  it('starts after the chosen day, leaves out filtered kinds and stops at the limit', () => {
    const start: CalendarItem = { ...out('s', '2026-10-13', '2026-10-13'), kind: 'start' }
    const items = [out('now', '2026-10-05', '2026-10-20'), out('a', '2026-10-12', '2026-10-12'), start]
    expect(comingUp(items, FRI, new Set()).map((i) => i.key)).toEqual(['a', 's'])
    expect(comingUp(items, FRI, new Set(['timeoff'])).map((i) => i.key)).toEqual(['s'])
    expect(comingUp(items, FRI, new Set(), 1)).toHaveLength(1)
  })
})

describe('month bars', () => {
  it('puts overlapping absences in separate lanes and reuses a free one', () => {
    const bars = weekBars([out('a', '2026-10-05', '2026-10-06'), out('b', '2026-10-06', '2026-10-08'), out('c', '2026-10-07', '2026-10-09')], WEEK)
    expect(bars.map((b) => [b.item.key, b.lane, b.start, b.end])).toEqual([
      ['a', 0, 0, 1],
      ['b', 1, 1, 3],
      ['c', 0, 2, 4],
    ])
  })

  it('carries a long absence through the week edges', () => {
    const [bar] = weekBars([out('a', '2026-10-01', '2026-10-20')], WEEK)
    expect(bar).toMatchObject({ start: 0, end: 6, continuesBefore: true, continuesAfter: true })
  })
})

describe('team rows', () => {
  const person = (over: Partial<Person>): Person => ({ ...sample().people[1], id: 'p', startDate: '2020-01-01', endDate: undefined, ...over })

  it('covers every day once', () => {
    const cells = teamCells(person({}), [out('a', '2026-10-06', '2026-10-08', 'p')], WEEK, FRI)
    expect(cells.reduce((n, c) => n + c.span, 0)).toBe(7)
    expect(cells.find((c) => c.item)).toMatchObject({ from: '2026-10-06', span: 3 })
  })

  it('shades days before a start and after a past last day, never a last day to come', () => {
    expect(teamCells(person({ startDate: '2026-10-07' }), [], WEEK, FRI)[0]).toMatchObject({ span: 2, away: true })
    expect(teamCells(person({ endDate: '2026-10-06' }), [], WEEK, FRI).at(-1)).toMatchObject({ from: '2026-10-07', span: 5, away: true })
    expect(teamCells(person({ endDate: '2026-10-09' }), [], WEEK, FRI).some((c) => c.away)).toBe(false)
  })

  it('lists everyone on the team once', () => {
    const db = sample()
    const ids = teamGroups(db, [], WEEK, FRI).flatMap((g) => g.rows.map((r) => r.person.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.sort()).toEqual(db.people.filter((p) => p.startDate <= WEEK[6] && (!p.endDate || p.endDate >= WEEK[0])).map((p) => p.id).sort())
  })
})

describe('list', () => {
  it('lists a long absence once, then names it on later days with something on', () => {
    const start: CalendarItem = { ...out('s', '2026-10-13', '2026-10-13'), kind: 'start' }
    const weeks = listWeeks([out('a', '2026-10-08', '2026-10-14'), start], '2026-10-05', '2026-10-18', NONE)
    expect(weeks.map((w) => w.monday)).toEqual(['2026-10-05', '2026-10-12'])
    expect(weeks[0].days.map((d) => d.date)).toEqual(['2026-10-08'])
    expect(weeks[1].days).toHaveLength(1)
    expect(weeks[1].days[0].items.map((i) => i.key)).toEqual(['s'])
    expect(weeks[1].days[0].alsoOut.map((i) => i.key)).toEqual(['a'])
  })
})

describe('calendar files', () => {
  it('exports time off as out only, and no one in an id', () => {
    const db = sample()
    const items = calendarItems(db, as(db, 'admin'), FRI, FROM, TO)
    const text = exportICS(items, 'Ledgerlark').replace(/\r\n /g, '')
    expect(items.some((i) => i.detail?.startsWith('Vacation'))).toBe(true)
    expect(text).not.toMatch(/vacation|bereavement|sick/i)
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(items.length)
    const uids = text.match(/^UID:.*$/gm)!
    expect(new Set(uids).size).toBe(items.length)
    expect(uids.every((u) => /^UID:cal-[0-9a-f]{16}@first-twenty$/.test(u))).toBe(true)
  })

  it('gives an interview its real length', () => {
    const db = sample()
    const i = calendarItems(db, as(db, 'admin'), FRI, FROM, TO).find((x) => x.start)!
    const iv = db.interviews.find((x) => x.startsAt === i.start)!
    expect(Date.parse(i.end!) - Date.parse(i.start!)).toBe(iv.durationMin * 60_000)
  })

  const FILE = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nSUMMARY:Dentist\nDTSTART;VALUE=DATE:20261013\nDTEND;VALUE=DATE:20261015\nEND:VEVENT\nEND:VCALENDAR'

  it("never sends a person's own events back out, and can keep only Busy", () => {
    const r = bringIn(FILE, 'me.ics', FRI, false)
    if (!r.ok) throw new Error(r.reason)
    const mine = myItems(r.calendar, FROM, TO)
    expect(mine).toMatchObject([{ kind: 'mine', title: 'Dentist', from: '2026-10-13', to: '2026-10-14' }])
    expect(exportICS(mine, 'Ledgerlark')).not.toContain('Dentist')
    expect(JSON.stringify(bringIn(FILE, 'me.ics', FRI, true))).not.toContain('Dentist')
  })

  it('says so when a file has nothing near today', () => {
    expect(bringIn(FILE, 'me.ics', '2029-01-01', false).ok).toBe(false)
  })
})
