// People > Engagement (Admin view): whether new hires' 30- and 90-day check-ins happened on time, from the
// onboarding checklists. It never rates or scores anyone, and it has no survey sections: docs/SPEC.md keeps
// engagement surveys under "Will not have" (product owner's decision, 2026-12-13; see src/domain/engagement.ts).
import { useMemo } from 'react'
import { checkInsByQuarter, checkInsLast6Months } from '@/domain/engagement'
import { MIN_RATE_N } from '@/domain/retention'
import { today } from '@/lib/dates'
import { useDB } from '@/store/db'
import { ColumnChart, EmptyState, Panel, Stat } from '@/ui'

export function EngagementTab() {
  const db = useDB((s) => s.db)
  const t = today()
  const quarters = useMemo(() => checkInsByQuarter(db, t), [db, t])
  const recent = useMemo(() => checkInsLast6Months(db, t), [db, t])
  const pct = recent.total >= MIN_RATE_N ? Math.round((recent.onTime / recent.total) * 100) : null
  const anyCheckIns = quarters.some((q) => q.onTime + q.late + q.overdue > 0)

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13.5px] text-ink-3">
        Whether new hires' 30- and 90-day check-ins happened on time. Company totals only: no one is rated, scored or ranked here.
      </p>

      <section aria-label="Check-ins in the last 6 months" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat
          label="On time, last 6 months"
          value={`${recent.onTime} of ${recent.total}`}
          sub={pct != null ? `${pct}% of check-ins due` : recent.total ? `A rate shows from ${MIN_RATE_N} check-ins.` : 'No check-ins were due'}
        />
        <Stat label="Done late" value={String(recent.late)} sub="Done after the due date" />
        <Stat label="Still open, overdue" value={String(recent.overdue)} sub="Past the due date and not done" />
      </section>

      <Panel title="Check-ins done on time" subtitle="30- and 90-day check-ins from onboarding checklists, by the quarter they were due" icon="calendar-check">
        {anyCheckIns ? (
          <ColumnChart
            categories={quarters.map((q) => ({ key: q.key, label: q.label }))}
            series={[
              { key: 'onTime', label: 'On time', values: quarters.map((q) => q.onTime) },
              { key: 'late', label: 'Done late', values: quarters.map((q) => q.late) },
              { key: 'overdue', label: 'Still open, overdue', values: quarters.map((q) => q.overdue) },
            ]}
            categoryHeader="Quarter"
            ariaLabel={`Check-ins per quarter. ${quarters.map((q) => `${q.label}: ${q.onTime} on time, ${q.late} late, ${q.overdue} overdue`).join('; ')}.`}
          />
        ) : (
          <EmptyState compact icon="calendar-check" title="No check-ins due yet" body="New hires' 30- and 90-day check-ins count here once they come due." />
        )}
        <p className="mt-2 text-[13.5px] text-ink-2">Counts whether check-ins happened on time, not how anyone did.</p>
      </Panel>
    </div>
  )
}
