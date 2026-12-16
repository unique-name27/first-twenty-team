// People > Retention (Admin view): retention, turnover and absence for the whole company.
// Totals only: no names, and absence in two buckets that never say which kind of time off it was.
// The figures come from src/domain/retention.ts.
import { useMemo } from 'react'
import { headcountSeries } from '@/domain/people'
import { absenceByMonth, absenceRate, averageHeadcount, averageTenureMonths, exitKind, exitsByQuarter, MIN_RATE_N, neverStarted, retention12, turnover12 } from '@/domain/retention'
import type { DB } from '@/domain/types'
import { addDays, addMonths, fmtMonth, today } from '@/lib/dates'
import { plural } from '@/lib/format'
import { useDB } from '@/store/db'
import { ColumnChart, EmptyState, Panel, Stat, StepChart } from '@/ui'

const EXIT_LABEL = { voluntary: 'Voluntary', involuntary: 'Involuntary', unrecorded: 'Type not recorded' } as const

function monthLabels(months: string[]): string[] {
  return months.map((m, i) => {
    const [mon, year] = fmtMonth(m).split(' ')
    return i === 0 || months[i - 1].slice(0, 4) !== m.slice(0, 4) ? `${mon} ${year}` : mon
  })
}

function useRetention(db: DB, t: string) {
  return useMemo(() => {
    const points = headcountSeries(db, t)
    const quarters = exitsByQuarter(db, t)
    const absence = absenceByMonth(db, t)
    const absenceFrom = absence[0]?.month ?? t
    const absenceTo = addDays(addMonths(absence[absence.length - 1]?.month ?? t, 1), -1)
    const exits = db.people.filter((p) => p.endDate && p.endDate <= t && !neverStarted(p))
    return {
      points,
      from: points[0]?.date ?? t,
      markers: exits.map((p) => ({ date: p.endDate as string, label: `1 exit (${EXIT_LABEL[exitKind(p.separation?.type)].toLowerCase()})` })),
      retention: retention12(db, t),
      turnover: turnover12(db, t),
      tenure: averageTenureMonths(db, t),
      quarters,
      absence,
      absenceTotals: absenceRate(absence, absence.length ? averageHeadcount(db, absenceFrom, absenceTo) : 0),
    }
  }, [db, t])
}

const tooFew = `A rate shows once the group is at least ${MIN_RATE_N} people.`

export function RetentionTab() {
  const db = useDB((s) => s.db)
  const t = today()
  const r = useRetention(db, t)

  if (r.points.length === 0 || r.tenure.n <= 1) {
    return (
      <Panel>
        <EmptyState icon="trend" title="Nothing to measure yet" body="Retention, turnover and absence show here once you have employees beyond yourself." />
      </Panel>
    )
  }

  const exitKinds = (['voluntary', 'involuntary', 'unrecorded'] as const).filter((k) => k !== 'unrecorded' || r.quarters.some((q) => q.unrecorded > 0))
  const totalExits = r.quarters.reduce((s, q) => s + q.voluntary + q.involuntary + q.unrecorded, 0)
  const absenceLabels = monthLabels(r.absence.map((m) => m.month))
  const absenceRange = r.absence.length ? `${fmtMonth(r.absence[0].month)} to ${fmtMonth(r.absence[r.absence.length - 1].month)}` : ''

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13.5px] text-ink-3">
        Company totals only: no names and no kinds of leave. With fewer than 20 people, one exit moves these numbers a lot, so counts come first.
      </p>

      <section aria-label="Key numbers" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="12-month retention"
          value={r.retention.pct != null ? `${r.retention.pct}%` : `${r.retention.count} of ${r.retention.base}`}
          sub={r.retention.pct != null ? `${r.retention.count} of the ${r.retention.base} employed a year ago are still here` : `still here of those employed a year ago. ${tooFew}`}
        />
        <Stat
          label="12-month turnover"
          value={r.turnover.pct != null ? `${r.turnover.pct}%` : plural(r.turnover.count, 'exit')}
          sub={r.turnover.pct != null ? `${plural(r.turnover.count, 'exit')}, average headcount ${r.turnover.base}` : `Average headcount ${r.turnover.base}. ${tooFew}`}
        />
        <Stat label="Average tenure" value={`${r.tenure.months} mo`} sub={`Across the ${plural(r.tenure.n, 'employee')} here today`} />
        <Stat
          label="Absence rate, last 6 months"
          value={r.absenceTotals.pct != null ? `${r.absenceTotals.pct}%` : plural(r.absenceTotals.days, 'day')}
          sub={
            r.absenceTotals.pct != null
              ? `${plural(r.absenceTotals.days, 'day')} off of ${r.absenceTotals.available.toLocaleString('en-US')} workdays`
              : `off in ${absenceRange}. ${tooFew}`
          }
        />
      </section>

      <Panel title="Retention: headcount over time" subtitle="Employees on each day since the first hire. Each mark on the baseline is an exit." icon="trend">
        <StepChart
          series={[{ key: 'actual', label: '', points: r.points, style: 'solid' }]}
          from={r.from}
          to={t}
          height={230}
          todayDate={t}
          markers={r.markers}
          valueLabel="employees"
          ariaLabel={`Headcount from ${fmtMonth(r.from)} to today: ${r.points[r.points.length - 1]?.value ?? 0} today, ${plural(r.markers.length, 'exit')} along the way.`}
        />
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Turnover: exits per quarter" subtitle="Voluntary is a resignation. Involuntary is a termination, a layoff or a contract that ended." icon="log-out">
          <ColumnChart
            categories={r.quarters.map((q) => ({ key: q.key, label: q.label }))}
            series={exitKinds.map((k) => ({ key: k, label: EXIT_LABEL[k], values: r.quarters.map((q) => q[k]) }))}
            categoryHeader="Quarter"
            ariaLabel={`Exits per quarter, ${r.quarters[0]?.label ?? ''} to ${r.quarters[r.quarters.length - 1]?.label ?? ''}: ${plural(totalExits, 'exit')} in all. ${r.quarters
              .filter((q) => q.voluntary + q.involuntary + q.unrecorded > 0)
              .map((q) => `${q.label}: ${q.voluntary} voluntary, ${q.involuntary} involuntary`)
              .join('; ')}`}
          />
          <p className="mt-2 text-[13.5px] text-ink-2">
            Last 12 months: {plural(r.turnover.count, 'exit')} ({r.turnover.voluntary} voluntary, {r.turnover.involuntary} involuntary).
          </p>
        </Panel>

        <Panel title="Absence: workdays off per month" subtitle="Approved time off in the last 6 whole months. Protected leave shows on the Time off tab instead." icon="calendar">
          {r.absenceTotals.days === 0 ? (
            <EmptyState compact icon="calendar" title="No time off taken" body={`Nobody took approved time off from ${absenceRange}.`} />
          ) : (
            <ColumnChart
              categories={r.absence.map((m, i) => ({ key: m.month, label: absenceLabels[i] }))}
              series={[
                { key: 'planned', label: 'Vacation', values: r.absence.map((m) => m.planned) },
                { key: 'other', label: 'Other time off', values: r.absence.map((m) => m.other) },
              ]}
              categoryHeader="Month"
              ariaLabel={`Workdays off per month, ${absenceRange}. Vacation: ${r.absence.map((m) => m.planned).join(', ')}. Other time off: ${r.absence.map((m) => m.other).join(', ')}.`}
            />
          )}
          <p className="mt-2 text-[13.5px] text-ink-2">Other time off groups every other kind, so no one can tell who was sick or why.</p>
        </Panel>
      </div>
    </div>
  )
}
