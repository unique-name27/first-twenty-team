// People > Engagement (Admin view). A skeleton: the check-in chart uses real checklist data; the
// engagement and satisfaction sections stay empty, with no numbers, until pulse surveys exist
// (docs/SPEC.md lists them under "Will not have"; see src/domain/engagement.ts).
import { useMemo } from 'react'
import { checkInsByQuarter, checkInsLast6Months } from '@/domain/engagement'
import { MIN_RATE_N } from '@/domain/retention'
import { today } from '@/lib/dates'
import { plural } from '@/lib/format'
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
      <p className="text-[13.5px] text-ink-3">Company totals only. No one is rated, scored or ranked here.</p>

      <section aria-label="Key numbers" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Engagement" value="None yet" sub="No pulse survey has run" />
        <Stat label="Satisfaction" value="None yet" sub="No pulse survey has run" />
        <Stat label="Survey responses" value="None yet" sub="Results show once at least 5 people answer" />
        <Stat
          label="Check-ins on time, last 6 months"
          value={`${recent.onTime} of ${recent.total}`}
          sub={pct != null ? `30- and 90-day check-ins, ${pct}%` : recent.total ? `30- and 90-day check-ins. A rate shows from ${MIN_RATE_N}.` : 'No check-ins were due'}
        />
      </section>

      <Panel title="Engagement and satisfaction over time" subtitle="Company averages per quarterly pulse survey, 1 to 5" icon="trend">
        <EmptyState
          compact
          icon="trend"
          title="No pulse survey yet"
          body="Pulse surveys are not available yet. When they are, answers stay anonymous and show only as company averages, once at least 5 people answer."
        />
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="How the answers spread" subtitle="One question at a time, 1 (strongly disagree) to 5 (strongly agree)" icon="chart">
          <EmptyState compact icon="chart" title="No answers yet" body="Each question's spread shows here after a survey with at least 5 answers." />
        </Panel>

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
          <p className="mt-2 text-[13.5px] text-ink-2">
            Counts whether check-ins happened on time, not how anyone did. {recent.overdue > 0 && `${plural(recent.overdue, 'check-in')} overdue in the last 6 months.`}
          </p>
        </Panel>
      </div>
    </div>
  )
}
