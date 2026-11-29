import { describe, expect, it } from 'vitest'
import { blankDB } from '@/data/blank'
import { checkInsByQuarter, checkInsLast6Months } from '@/domain/engagement'
import { quarterLabel, quarterStart } from '@/domain/retention'
import type { ChecklistTask, DB } from '@/domain/types'

function task(over: Partial<ChecklistTask>): ChecklistTask {
  return { id: `t-${Math.random()}`, templateTaskId: 'on-checkin-30', title: '30-day check-in', ownerRole: 'manager', dueOn: '', status: 'open', category: 'culture', statutory: false, ...over }
}

function db(tasks: ChecklistTask[]): DB {
  const d = blankDB({ companyName: 'Ledgerlark', founderFirstName: 'Maya', founderLastName: 'Raman', foundedOn: '2025-02-03' })
  d.checklists = [{ id: 'cl-1', personId: d.people[0].id, kind: 'onboarding', templateId: 'onboarding', anchorDate: '2026-01-05', createdOn: '2026-01-05', tasks }]
  return d
}

describe('quarterStart and quarterLabel', () => {
  it('name the calendar quarter of a date', () => {
    expect(quarterStart('2026-08-17')).toBe('2026-07-01')
    expect(quarterStart('2026-12-31')).toBe('2026-10-01')
    expect(quarterLabel('2026-02-28')).toBe('Q1 2026')
  })
})

describe('check-ins', () => {
  const d = db([
    task({ dueOn: '2026-02-04', status: 'done', doneOn: '2026-02-04' }), // on time (Q1)
    task({ dueOn: '2026-05-05', status: 'done', doneOn: '2026-05-12', templateTaskId: 'on-checkin-90' }), // late (Q2)
    task({ dueOn: '2026-08-03', status: 'open' }), // overdue (Q3)
    task({ dueOn: '2026-08-10', status: 'not_applicable' }), // left out
    task({ dueOn: '2026-08-12', status: 'done', doneOn: '2026-08-11', templateTaskId: 'on-security-training' }), // not a check-in
    task({ dueOn: '2026-10-01', status: 'open' }), // due after today: not counted yet
  ])

  it('counts each check-in by how it went, per quarter', () => {
    const q = checkInsByQuarter(d, '2026-09-15')
    expect(q.map((x) => x.label)).toEqual(['Q4 2025', 'Q1 2026', 'Q2 2026', 'Q3 2026'])
    expect(q[1]).toMatchObject({ onTime: 1, late: 0, overdue: 0 })
    expect(q[2]).toMatchObject({ onTime: 0, late: 1, overdue: 0 })
    expect(q[3]).toMatchObject({ onTime: 0, late: 0, overdue: 1 })
  })

  it('totals the last 6 months', () => {
    // Mar 16 to Sep 15: the late May one and the overdue August one.
    expect(checkInsLast6Months(d, '2026-09-15')).toEqual({ onTime: 0, late: 1, overdue: 1, total: 2 })
  })

  it('does not call a check-in overdue on its due date', () => {
    expect(checkInsLast6Months(db([task({ dueOn: '2026-09-15' })]), '2026-09-15').total).toBe(0)
  })
})
