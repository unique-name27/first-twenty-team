// Org chart: a top-down tree of boxes built from managerId, people without a manager on top. Under each
// manager, the biggest teams (up to 4) sit side by side; everyone else, smaller teams included, stacks
// in one column joined by a line down its side, with a stacked team's people indented under their
// manager. So a company of 20 fits a laptop screen without scrolling sideways.
// It stays a keyboard-navigable tree (role=tree, nested role=group): Up and Down move through the people
// in reading order, Right and Left expand or collapse, Home and End jump, Enter opens the profile. The
// keys are not spelled out on the page; the tree role announces them. Planned roles from the headcount
// plan show as dashed boxes; incoming people are marked 'Starts Oct 19'. On a screen too narrow even
// for that (a phone), the chart scrolls sideways inside its own frame; the page never does.
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { links, navigate } from '@/app/router'
import { useViewer } from '@/app/useViewer'
import { fullName, onLeave } from '@/domain/people'
import type { PlanSlot } from '@/domain/types'
import { fmtQuarter, fmtShort, today } from '@/lib/dates'
import { useDB } from '@/store/db'
import { Badge, Button, cx, Icon, Switch } from '@/ui'
import { allOrgIds, buildOrgTree, type OrgNode, orgColumns, teamsFirst, visibleOrgNodes } from './helpers'
import { EmpNo } from './parts'

const SLOT_STATUS: Record<PlanSlot['status'], string> = {
  planned: 'Planned',
  open: 'Hiring now',
  offer: 'Offer stage',
  filled: 'Filled',
  cut: 'Cut',
}

function countDescendants(n: OrgNode): number {
  return n.children.reduce((t, c) => t + 1 + countDescendants(c), 0)
}

/** The line weight shared by every connector, so the bars and the stems meet. */
const LINK = 'ft-orgchart__link pointer-events-none border-line-strong'

export function OrgChart() {
  const db = useDB((s) => s.db)
  const viewer = useViewer()
  const t = today()
  const canPlan = viewer.role !== 'employee'
  const [showPlanned, setShowPlanned] = useState(true)
  const [showContractors, setShowContractors] = useState(false)
  const roots = useMemo(
    () => teamsFirst(buildOrgTree(db, t, { planned: canPlan && showPlanned, contractors: showContractors })),
    [db, t, canPlan, showPlanned, showContractors],
  )
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const expanded = useMemo(() => new Set(allOrgIds(roots).filter((id) => !collapsed.has(id))), [roots, collapsed])
  const visible = useMemo(() => visibleOrgNodes(roots, expanded), [roots, expanded])
  const [focusId, setFocusId] = useState<string | null>(null)
  const active = visible.some((v) => v.node.id === focusId) ? focusId : (visible[0]?.node.id ?? null)
  const refs = useRef(new Map<string, HTMLLIElement>())
  const frameRef = useRef<HTMLDivElement>(null)
  const centered = useRef(false)

  // A chart wider than its frame opens with the top box (the founder) in the middle, not at the left
  // edge. Once only: expanding, collapsing or switching planned roles keeps wherever the user scrolled.
  useLayoutEffect(() => {
    if (centered.current) return
    const frame = frameRef.current
    const first = roots[0]
    const top = first ? refs.current.get(first.id)?.querySelector<HTMLElement>(':scope > .ft-orgnode') : null
    if (!frame || !top) return
    centered.current = true
    const f = frame.getBoundingClientRect()
    const b = top.getBoundingClientRect()
    frame.scrollLeft += b.left + b.width / 2 - (f.left + f.width / 2)
  }, [roots])

  const focus = (id: string | undefined) => {
    if (!id) return
    setFocusId(id)
    refs.current.get(id)?.focus()
  }
  const toggle = (id: string, open?: boolean) =>
    setCollapsed((s) => {
      const next = new Set(s)
      const isOpen = !s.has(id)
      const want = open ?? !isOpen
      if (want) next.delete(id)
      else next.add(id)
      return next
    })

  const openNode = (n: OrgNode) => {
    if (n.kind === 'person' && n.person) navigate('person', n.person.id)
    else if ((n.kind === 'contractor' || n.kind === 'advisor') && n.contractor) navigate('contractor', n.contractor.id)
    else if (n.kind === 'planned' && n.slot) {
      const jobId = n.slot.jobId
      const job = jobId ? db.jobs.find((j) => j.id === jobId) : undefined
      if (job && (viewer.role === 'admin' || job.hiringManagerId === viewer.personId)) navigate('job', job.id)
      else if (viewer.role === 'admin') navigate('comp', 'plan')
    }
  }

  const onKey = (e: React.KeyboardEvent, n: OrgNode) => {
    // Nested treeitems: a key on a report must not also act on every manager above it.
    if (e.target !== e.currentTarget) return
    const i = visible.findIndex((v) => v.node.id === n.id)
    const row = visible[i]
    const hasKids = n.children.length > 0
    const isOpen = expanded.has(n.id)
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        focus(visible[i + 1]?.node.id)
        break
      case 'ArrowUp':
        e.preventDefault()
        focus(visible[i - 1]?.node.id)
        break
      case 'Home':
        e.preventDefault()
        focus(visible[0]?.node.id)
        break
      case 'End':
        e.preventDefault()
        focus(visible[visible.length - 1]?.node.id)
        break
      case 'ArrowRight':
        e.preventDefault()
        if (hasKids && !isOpen) toggle(n.id, true)
        else if (hasKids) focus(n.children[0]?.id)
        break
      case 'ArrowLeft':
        e.preventDefault()
        if (hasKids && isOpen) toggle(n.id, false)
        else if (row?.parentId) focus(row.parentId)
        break
      case 'Enter':
        e.preventDefault()
        openNode(n)
        break
      case ' ':
        e.preventDefault()
        if (hasKids) toggle(n.id)
        break
    }
  }

  const labelOf = (n: OrgNode) => {
    const p = n.person
    const incoming = !!p && p.startDate > t
    const leave = p ? onLeave(db, p.id, t) : undefined
    return n.kind === 'person' && p
      ? `#${p.hireNumber} ${fullName(p)}, ${p.title}${incoming ? `, starts ${fmtShort(p.startDate)}` : ''}${leave ? ', on leave' : ''}`
      : n.kind === 'planned' && n.slot
        ? `Planned role: ${n.slot.title}, ${fmtQuarter(n.slot.quarter)}, ${SLOT_STATUS[n.slotStatus ?? 'planned']}`
        : n.contractor
          ? `${n.kind === 'advisor' ? 'Advisor' : 'Contractor'}: ${n.contractor.entityName || n.contractor.name}`
          : n.id
  }

  /** One box: the person's number and name, their title, then any badges. */
  const box = (n: OrgNode, hasKids: boolean, isOpen: boolean): ReactNode => {
    const p = n.person
    const incoming = !!p && p.startDate > t
    const leave = p ? onLeave(db, p.id, t) : undefined
    const badges =
      n.kind === 'person' && p ? (
        incoming || leave ? (
          <>
            {incoming && (
              <Badge tone="accent" icon="calendar">
                Starts {fmtShort(p.startDate)}
              </Badge>
            )}
            {leave && <Badge tone="neutral">On leave</Badge>}
          </>
        ) : null
      ) : n.kind === 'planned' && n.slot ? (
        <Badge tone={n.slotStatus === 'open' ? 'accent' : 'outline'}>{SLOT_STATUS[n.slotStatus ?? 'planned']}</Badge>
      ) : n.contractor ? (
        <Badge tone="outline">{n.kind === 'advisor' ? 'Advisor' : 'Contractor'}</Badge>
      ) : null
    return (
      <div
        className={cx(
          'ft-orgnode',
          n.kind === 'planned' ? 'ft-orgnode--planned' : n.kind === 'person' ? 'ft-orgnode--person' : 'ft-orgnode--contractor',
          active === n.id && 'ft-orgnode--active',
          'flex w-36 flex-col items-stretch rounded-md text-center transition-colors',
          n.kind === 'planned'
            ? 'border-2 border-dashed border-line-strong bg-surface'
            : n.kind === 'person'
              ? 'border border-line-strong bg-surface hover:border-ink-3'
              : 'border border-dotted border-line-strong bg-surface-2 hover:border-ink-3',
          active === n.id && 'border-accent',
        )}
      >
        <span className="flex flex-col items-center gap-0.5 px-3 py-2.5">
          {n.kind === 'person' && p ? (
            <>
              <span className="flex flex-wrap items-baseline justify-center gap-x-1.5">
                <EmpNo n={p.hireNumber} />
                <span className="font-semibold text-ink">{fullName(p)}</span>
              </span>
              <span className="text-[13px] text-ink-3">{p.title}</span>
            </>
          ) : n.kind === 'planned' && n.slot ? (
            <>
              <span className="font-semibold text-ink-2">{n.slot.title}</span>
              <span className="text-[13px] text-ink-3">
                Planned for {fmtQuarter(n.slot.quarter)}
                {n.slot.isBackfill ? ', backfill' : ''}
              </span>
            </>
          ) : n.contractor ? (
            <>
              <span className="font-semibold text-ink">{n.contractor.entityName || n.contractor.name}</span>
              <span className="line-clamp-2 text-[13px] text-ink-3">{n.contractor.scope}</span>
            </>
          ) : null}
          {badges && <span className="mt-1 flex flex-wrap justify-center gap-1.5">{badges}</span>}
        </span>
        {hasKids && (
          // The mouse way to open or close a team; the keyboard uses Right and Left on the box itself.
          <span
            aria-hidden
            onClick={(e) => {
              e.stopPropagation()
              setFocusId(n.id)
              toggle(n.id)
            }}
            className="ft-orgnode__toggle flex min-h-10 items-center justify-center gap-1 border-t border-line text-[13px] text-ink-3 hover:bg-surface-2 hover:text-ink"
            title={isOpen ? 'Collapse' : 'Expand'}
          >
            <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={16} />
            {countDescendants(n)} below
          </span>
        )}
      </div>
    )
  }

  /** The treeitem props and handlers every box shares. */
  const itemProps = (n: OrgNode, level: number, setsize: number, posinset: number) => {
    const hasKids = n.children.length > 0
    const label = labelOf(n)
    return {
      ref: (el: HTMLLIElement | null) => {
        if (el) refs.current.set(n.id, el)
        else refs.current.delete(n.id)
      },
      role: 'treeitem',
      'aria-level': level,
      'aria-setsize': setsize,
      'aria-posinset': posinset,
      'aria-expanded': hasKids ? expanded.has(n.id) : undefined,
      'aria-selected': active === n.id,
      'aria-label': hasKids ? `${label}, ${countDescendants(n)} below` : label,
      tabIndex: active === n.id ? 0 : -1,
      onKeyDown: (e: React.KeyboardEvent) => onKey(e, n),
      onFocus: (e: React.FocusEvent) => {
        if (e.target === e.currentTarget) setFocusId(n.id)
      },
      onClick: (e: React.MouseEvent) => {
        // Only the box opens a profile: a click in the space around a team does nothing.
        if (!(e.target as Element).closest('.ft-orgnode') || (e.target as Element).closest('[role="treeitem"]') !== e.currentTarget) return
        setFocusId(n.id)
        openNode(n)
      },
    } as const
  }

  /** A manager's open team below their box: a stem, then the group. */
  const below = (n: OrgNode, level: number): ReactNode =>
    n.children.length > 0 && expanded.has(n.id) ? (
      <>
        <span aria-hidden className={cx(LINK, 'block h-5 border-l-2')} />
        <ul role="group" className="flex items-start">
          {siblings(n.children, level + 1, n.id)}
        </ul>
      </>
    ) : null

  /** The bar over one column and the stem down into it. Columns hang from a shared bar under the manager. */
  const hang = (col: number, cols: number): ReactNode => (
    <>
      {col > 0 && <span aria-hidden className={cx(LINK, 'absolute top-0 left-0 w-1/2 border-t-2')} />}
      {col < cols - 1 && <span aria-hidden className={cx(LINK, 'absolute top-0 right-0 w-1/2 border-t-2')} />}
      <span aria-hidden className={cx(LINK, 'absolute top-0 left-[calc(50%-1px)] h-5 border-l-2')} />
    </>
  )

  /**
   * Boxes in a stacked column: a line down the left side with a short tick to each box. A stacked team's
   * open reports stack again, indented under their manager's box.
   */
  const stackItems = (list: OrgNode[], level: number, setsize: number, firstPos: number, connected: boolean): ReactNode =>
    list.map((n, j) => {
      const hasKids = n.children.length > 0
      const isOpen = expanded.has(n.id)
      return (
        <li key={n.id} {...itemProps(n, level, setsize, firstPos + j)} className={cx('ft-orgchart__item relative cursor-pointer', (connected || j > 0) && 'pt-2')}>
          {connected && (
            <>
              <span aria-hidden className={cx(LINK, 'absolute top-0 -left-[9px] border-l-2', j < list.length - 1 ? 'h-full' : 'h-[30px]')} />
              <span aria-hidden className={cx(LINK, 'absolute top-[30px] -left-[9px] w-[9px] border-t-2')} />
            </>
          )}
          {box(n, hasKids, isOpen)}
          {hasKids && isOpen && (
            <ul role="group" className="relative flex flex-col pl-4">
              {stackItems(n.children, level + 1, n.children.length, 1, true)}
            </ul>
          )}
        </li>
      )
    })

  /**
   * One manager's reports (or the top row), already in teamsFirst order: the biggest teams get a column
   * each, side by side, and everyone else shares one last column, stacked.
   */
  const siblings = (list: OrgNode[], level: number, parentId: string | null): ReactNode => {
    const { columns, stacked } = orgColumns(list)
    const cols = columns.length + (stacked.length > 0 ? 1 : 0)
    return (
      <>
        {columns.map((n, i) => (
          <li key={n.id} {...itemProps(n, level, list.length, i + 1)} className={cx('ft-orgchart__item relative flex cursor-pointer flex-col items-center px-1', parentId && 'pt-5')}>
            {parentId && hang(i, cols)}
            {box(n, true, expanded.has(n.id))}
            {below(n, level)}
          </li>
        ))}
        {stacked.length > 0 && (
          <li role="none" className={cx('relative flex flex-col items-center px-1', parentId && 'pt-5')}>
            {parentId && hang(cols - 1, cols)}
            <ul role="none" className={cx('relative flex flex-col', parentId && 'pl-4')}>
              {parentId && <span aria-hidden className={cx(LINK, 'absolute top-0 right-1/2 left-[7px] border-t-2')} />}
              {stackItems(stacked, level, list.length, columns.length + 1, !!parentId)}
            </ul>
          </li>
        )}
      </>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" icon="plus" onClick={() => setCollapsed(new Set())}>
            Expand all
          </Button>
          <Button variant="ghost" size="sm" icon="minus" onClick={() => setCollapsed(new Set(allOrgIds(roots)))}>
            Collapse all
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-6">
        {canPlan && <Switch checked={showPlanned} onChange={setShowPlanned} label="Show planned roles" />}
        <Switch checked={showContractors} onChange={setShowContractors} label="Show contractors and advisors" />
      </div>
      {/* Too wide for a phone, the chart scrolls sideways in here; w-max with min-w-full centers a narrower one. */}
      <div ref={frameRef} className="ft-orgchart overflow-x-auto pb-2">
        <ul role="tree" aria-label="Org chart" className="mx-auto flex w-max min-w-full items-start justify-center gap-6 py-1">
          {siblings(roots, 1, null)}
        </ul>
      </div>
      {visible.length === 0 && <p className="text-[14px] text-ink-3">No one to show yet.</p>}
      <p className="text-[13px] text-ink-3">
        Built from each person's manager. Change a manager with Change job or pay on their profile.{' '}
        {viewer.role === 'admin' && (
          <a href={links.comp('plan')} className="-my-2.5 inline-flex min-h-10 items-center font-semibold text-accent hover:underline">
            Planned roles come from the headcount plan.
          </a>
        )}
      </p>
    </div>
  )
}
