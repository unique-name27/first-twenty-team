import { describe, expect, it } from 'vitest'
import { blankDB } from '@/data/blank'
import {
  absenceBucket,
  absenceByMonth,
  absenceRate,
  averageHeadcount,
  averageTenureMonths,
  exitKind,
  exitsByQuarter,
  neverStarted,
  retention12,
  turnover12,
} from '@/domain/retention'
import type { DB, Person, SeparationType, TimeOffRequest } from '@/domain/types'

// Ledgerlark-style sample: the founder from Feb 3 2025 and five hires on Jun 2 2025.
function db(opts: { hires?: number; leaver?: { endDate: string; type?: SeparationType } } = {}): DB {
  const d = blankDB({ companyName: 'Ledgerlark', founderFirstName: 'Maya', founderLastName: 'Raman', foundedOn: '2025-02-03' })
  d.holidays = []
  d.people[0] = { ...d.people[0], startDate: '2025-02-03' }
  for (let i = 0; i < (opts.hires ?? 5); i++) {
    const p: Person = { ...d.people[0], id: `p-${i}`, firstName: `Hire${i}`, lastName: 'Sample', isFounder: false, startDate: '2025-06-02', hireNumber: i + 2 }
    d.people.push(p)
  }
  if (opts.leaver) {
    const p = d.people[1]
    p.endDate = opts.leaver.endDate
    if (opts.leaver.type) p.separation = { type: opts.leaver.type, reason: 'Moved on', lastDay: opts.leaver.endDate }
  }
  return d
}

function request(over: Partial<TimeOffRequest>): TimeOffRequest {
  return { id: `r-${Math.random()}`, personId: 'p-0', policyId: 'pol-vacation', startDate: '', endDate: '', hours: 8, status: 'approved', requestedOn: '2026-01-05', ...over }
}

describe('exitKind', () => {
  it('counts resignations as voluntary and every other recorded exit as involuntary', () => {
    expect(exitKind('resigned_notice')).toBe('voluntary')
    expect(exitKind('resigned_no_notice')).toBe('voluntary')
    expect(exitKind('terminated')).toBe('involuntary')
    expect(exitKind('laid_off')).toBe('involuntary')
    expect(exitKind('contract_ended')).toBe('involuntary')
    expect(exitKind(undefined)).toBe('unrecorded')
  })
})

describe('turnover12', () => {
  it('divides the exits by the average daily headcount of the 12 months', () => {
    const d = db({ leaver: { endDate: '2026-03-31', type: 'resigned_notice' } })
    // Jul 1 2025 to Mar 31 2026: 274 days at 6; Apr 1 to Jun 30 2026: 91 days at 5.
    expect(averageHeadcount(d, '2025-07-01', '2026-06-30')).toBeCloseTo((274 * 6 + 91 * 5) / 365, 5)
    const t = turnover12(d, '2026-06-30')
    expect(t).toMatchObject({ count: 1, voluntary: 1, involuntary: 0, base: 5.8, pct: 17 })
  })

  it('leaves out exits before the window and last days still to come', () => {
    expect(turnover12(db({ leaver: { endDate: '2025-06-30', type: 'terminated' } }), '2026-06-30').count).toBe(0)
    expect(turnover12(db({ leaver: { endDate: '2026-07-31', type: 'terminated' } }), '2026-06-30').count).toBe(0)
  })

  it('shows no rate when the average headcount is under 5', () => {
    const t = turnover12(db({ hires: 2, leaver: { endDate: '2026-03-31', type: 'laid_off' } }), '2026-06-30')
    expect(t.count).toBe(1)
    expect(t.involuntary).toBe(1)
    expect(t.pct).toBeNull()
  })

  it('never shows a base of 5 next to no rate: an average just under 5 shows as 4.9', () => {
    // Five people all year; one leaves Jun 12, so 347 days at 5 and 18 at 4: 1807 / 365 = 4.95.
    const t = turnover12(db({ hires: 4, leaver: { endDate: '2026-06-12', type: 'resigned_notice' } }), '2026-06-30')
    expect(t.count).toBe(1)
    expect(t.pct).toBeNull()
    expect(t.base).toBe(4.9)
  })

  it('leaves out a hire who never started (offboarded before their start date)', () => {
    const d = db()
    d.people.push({ ...d.people[1], id: 'p-backout', hireNumber: 9, startDate: '2026-07-06', endDate: '2026-06-15', separation: { type: 'resigned_notice', reason: 'Took another offer', lastDay: '2026-06-15' } })
    expect(neverStarted(d.people[d.people.length - 1])).toBe(true)
    expect(neverStarted(d.people[1])).toBe(false)
    expect(turnover12(d, '2026-06-30').count).toBe(0)
    expect(exitsByQuarter(d, '2026-06-30').reduce((n, q) => n + q.voluntary + q.involuntary + q.unrecorded, 0)).toBe(0)
  })
})

describe('exitsByQuarter', () => {
  it('lists the quarters from the first hire to today, each exit under its kind', () => {
    const q = exitsByQuarter(db({ leaver: { endDate: '2026-03-31', type: 'resigned_notice' } }), '2026-06-30')
    expect(q.map((x) => x.label)).toEqual(['Q1 2025', 'Q2 2025', 'Q3 2025', 'Q4 2025', 'Q1 2026', 'Q2 2026'])
    expect(q[4]).toMatchObject({ start: '2026-01-01', end: '2026-03-31', voluntary: 1, involuntary: 0, unrecorded: 0 })
    expect(q.reduce((s, x) => s + x.voluntary + x.involuntary + x.unrecorded, 0)).toBe(1)
  })

  it('keeps only the last `count` quarters', () => {
    const q = exitsByQuarter(db(), '2026-06-30', 4)
    expect(q.map((x) => x.label)).toEqual(['Q3 2025', 'Q4 2025', 'Q1 2026', 'Q2 2026'])
  })

  it('files an exit with no separation record as unrecorded', () => {
    const q = exitsByQuarter(db({ leaver: { endDate: '2026-05-15' } }), '2026-06-30')
    expect(q[q.length - 1].unrecorded).toBe(1)
  })
})

describe('retention12 and averageTenureMonths', () => {
  it('counts who of the people here a year ago are still here', () => {
    expect(retention12(db({ leaver: { endDate: '2026-03-31', type: 'resigned_notice' } }), '2026-06-30')).toEqual({ count: 5, base: 6, pct: 83 })
    // Only the founder was here on Jun 30 2025 for a date of Jun 1 2026 minus 12 months: too few for a rate.
    expect(retention12(db(), '2026-05-31')).toEqual({ count: 1, base: 1, pct: null })
  })

  it('averages months since start across the people employed', () => {
    const t = averageTenureMonths(db(), '2026-06-02')
    expect(t.n).toBe(6)
    // The founder at 484 days, five hires at 365 days.
    expect(t.months).toBeCloseTo((484 + 5 * 365) / 6 / (365.25 / 12), 1)
  })
})

describe('absenceByMonth', () => {
  it('counts approved workdays off per whole month in two unnamed buckets', () => {
    const d = db()
    d.timeOffRequests = [
      request({ startDate: '2026-03-02', endDate: '2026-03-06' }), // Mon to Fri: 5 planned days in March
      request({ personId: 'p-1', policyId: 'pol-sick', startDate: '2026-04-30', endDate: '2026-05-01', partial: 'pm' }), // Thu, then a half Fri
      request({ personId: 'p-2', startDate: '2026-03-09', endDate: '2026-03-13', status: 'pending' }),
      request({ personId: 'p-3', startDate: '2026-03-16', endDate: '2026-03-20', status: 'declined' }),
    ]
    const m = absenceByMonth(d, '2026-07-15')
    expect(m.map((x) => x.month)).toEqual(['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01'])
    expect(m[2]).toMatchObject({ planned: 5, other: 0, available: 22 * 6 })
    expect(m[3]).toMatchObject({ planned: 0, other: 1 })
    expect(m[4]).toMatchObject({ planned: 0, other: 0.5 })
    expect(absenceRate(m, 6)).toMatchObject({ days: 6.5, pct: expect.any(Number) })
    expect(absenceRate(m, 4).pct).toBeNull()
  })

  it('skips holidays, weekends and days outside the employment', () => {
    const d = db({ leaver: { endDate: '2026-03-04', type: 'resigned_notice' } })
    d.holidays = [{ id: 'h', date: '2026-03-03', name: 'Company day' }]
    d.timeOffRequests = [request({ personId: 'p-0', startDate: '2026-02-28', endDate: '2026-03-06' })]
    // Sat Feb 28 and Sun Mar 1 are weekend, Mar 3 a holiday, and the last day is Mar 4: Mar 2 and 4 count.
    expect(absenceByMonth(d, '2026-04-01', 2)[1].planned).toBe(2)
  })

  it('never names a kind beyond vacation', () => {
    expect(absenceBucket('flexible_vacation')).toBe('planned')
    for (const k of ['sick', 'bereavement', 'reproductive_loss', 'jury_duty', 'unpaid'] as const) expect(absenceBucket(k)).toBe('other')
  })
})
