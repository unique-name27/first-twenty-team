// The top bar (docs/SPEC.md, Navigation). Wide screens: one row with the brand, the five work areas and the
// tools (sync, Undo, search, calendar, Ask, + New, account). Phones and narrow windows: brand, search and
// account stay fixed at the top (Shell.tsx holds the menu), and the other tools sit in a row above the page.
// Only one of the two is ever mounted, so a shortcut such as N never opens two menus.
//
// The account menu holds what people need now and then: Me, Settings, Display, shortcuts, the backup age
// and Viewing as.
import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { employeeModeAvailable, hiringManagerModeAvailable, pickablePeople } from '@/domain/access'
import { fullName } from '@/domain/people'
import type { Role } from '@/domain/types'
import { AskButton } from '@/features/assistant'
import { initials } from '@/lib/format'
import { useDB } from '@/store/db'
import { usePrefs } from '@/store/prefs'
import { isServedPage, useSyncStatus } from '@/sync'
import { Avatar, cx, Icon, type IconName, rovingKeyDown, rovingTabIndex, useEscape } from '@/ui'
import { useDevNav, useDevPage } from './devSlots'
import { DisplayDialog, NewMenu, openPalette, ShortcutDialog, SyncChip, UndoButton, useBackupAge, useServerHere } from './Header'
import { revealHomeCalendar } from './homeCalendar'
import { activeNavKey, mainNav } from './nav'
import { links, useRoute } from './router'
import { useViewer } from './useViewer'

const iconButton = 'ft-iconbtn ft-iconbtn--ghost inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-ink'

/**
 * True while the lg layout applies. It asks the page itself (an element only shown at lg), because the
 * breakpoints follow the zoomed layout width (styles.css), which media queries cannot see.
 */
export function useWide(probe: RefObject<HTMLElement | null>): boolean {
  const [wide, setWide] = useState(true)
  useLayoutEffect(() => {
    const read = () => setWide(!!probe.current && getComputedStyle(probe.current).display !== 'none')
    read()
    const seen = new ResizeObserver(read)
    seen.observe(document.body)
    return () => seen.disconnect()
  }, [probe])
  return wide
}

/** The company name and logo, linking Home. */
export function Brand({ meta, narrow }: { /** Show the stage and city under the name. */ meta?: boolean; narrow?: boolean }) {
  const company = useDB((s) => s.db.company)
  return (
    <a href="#home" className="ft-brand flex min-w-0 items-center gap-2.5 rounded-lg px-1 py-1">
      <span
        className={cx(
          'ft-brand__mark inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-ink',
          narrow && '@max-[20rem]/app:hidden',
        )}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
          <path d="M6 5v14M10 5v14M14 5v14M18 5v14M3.5 16.5 20.5 7.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </svg>
      </span>
      <span className="min-w-0">
        <span className="ft-brand__name block truncate font-display text-[16px] leading-tight font-bold text-ink">{company.name}</span>
        {meta && (
          <span className="ft-brand__meta block truncate text-[12px] text-ink-3">
            {company.stage} · {company.hq.city}, {company.hq.state}
          </span>
        )}
      </span>
    </a>
  )
}

function TabNav() {
  const viewer = useViewer()
  const route = useRoute()
  // A development page (src/app/devSlots.ts) belongs to no section, so no item is current on it.
  const active = useDevPage(route.view) ? null : activeNavKey(route.view, viewer)
  return (
    <nav aria-label="Main" className="ft-topnav min-w-0">
      <ul className="flex items-center gap-0.5">
        {mainNav(viewer).map((item) => {
          const on = item.key === active
          return (
            <li key={item.key}>
              <a
                href={item.href}
                aria-current={on ? 'page' : undefined}
                className={cx(
                  'ft-topnav__item',
                  on && 'ft-topnav__item--on',
                  'inline-flex h-11 items-center rounded-lg px-3 text-[15px] font-semibold whitespace-nowrap transition-colors xl:px-3.5',
                  on ? 'bg-accent-soft text-accent-soft-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
                )}
              >
                {item.label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

export function SearchIconButton() {
  return (
    <button type="button" aria-label="Search" title="Search people, candidates, jobs (Ctrl K)" onClick={openPalette} className={iconButton}>
      <Icon name="search" size={20} />
    </button>
  )
}

function CalendarButton() {
  const viewer = useViewer()
  // Employees land on Me, which has their own dates.
  if (viewer.role === 'employee') return null
  return (
    <a
      href={links.homeCalendar()}
      // Already there: the address does not change, so scroll to it again.
      onClick={() => window.location.hash === links.homeCalendar() && revealHomeCalendar()}
      aria-label="Calendar"
      title="Calendar"
      className={iconButton}
    >
      <Icon name="calendar" size={20} />
    </a>
  )
}

// ---------------------------------------------------------------------------------------------
// Account menu
// ---------------------------------------------------------------------------------------------

function ViewAsControl() {
  const db = useDB((s) => s.db)
  const viewer = useViewer()
  const setViewAs = usePrefs((s) => s.setViewAs)
  const managerMode = hiringManagerModeAvailable(db)
  const employeeMode = employeeModeAvailable(db)
  const roles: Array<{ value: Role; label: string; disabled?: boolean; why?: string }> = [
    { value: 'admin', label: 'Admin' },
    { value: 'manager', label: 'Manager', disabled: !managerMode, why: 'Appears once someone other than the founder manages people or a job' },
    // Still offered while in it, so the switch never strands someone in Employee view.
    { value: 'employee', label: 'Employee', disabled: !employeeMode && viewer.role !== 'employee', why: 'Appears with your first hire' },
  ]
  const ids = pickablePeople(db, viewer.role)
  const people = db.people.filter((p) => ids.includes(p.id)).sort((a, b) => a.hireNumber - b.hireNumber)
  const uid = useId().replace(/:/g, '')
  const selectId = `viewas-person-${uid}`
  return (
    <div className="ft-viewas rounded-xl border border-line bg-surface px-3 py-2.5">
      <div className="flex items-center justify-between">
        <span className="ft-viewas__title eyebrow">Viewing as</span>
        <span className="text-[11px] text-ink-3" title="Switching views is a preview. It does not protect data.">
          preview, not security
        </span>
      </div>
      <div
        role="radiogroup"
        aria-label="View"
        onKeyDown={(e) => rovingKeyDown(e, { select: true })}
        className="ft-segmented ft-viewas__roles mt-2 grid grid-cols-3 gap-1 rounded-lg bg-surface-2 p-0.5"
      >
        {roles.map((r, i) => (
          <button
            key={r.value}
            type="button"
            role="radio"
            aria-checked={viewer.role === r.value}
            tabIndex={rovingTabIndex(i, roles.map((x) => ({ on: viewer.role === x.value, disabled: x.disabled })))}
            disabled={r.disabled}
            title={r.disabled ? r.why : undefined}
            onClick={() => setViewAs(r.value, null)}
            className={cx(
              'ft-segmented__item',
              viewer.role === r.value && 'ft-segmented__item--on',
              'h-10 rounded-md text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              viewer.role === r.value ? 'bg-surface text-ink shadow-[inset_0_-2px_0_var(--accent)]' : 'text-ink-3 hover:text-ink',
            )}
          >
            {r.label}
          </button>
        ))}
      </div>
      <label htmlFor={selectId} className="ft-field__label mt-2.5 block text-[12px] font-semibold text-ink-3">
        Person
      </label>
      <div className="ft-select-wrap relative mt-1">
        <select
          id={selectId}
          value={viewer.personId ?? ''}
          onChange={(e) => setViewAs(viewer.role, e.target.value)}
          className="ft-select h-10 w-full cursor-pointer appearance-none truncate rounded-lg border border-[var(--control-border)] bg-surface pr-8 pl-2.5 text-[14px] font-semibold text-ink hover:border-ink-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
        >
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              #{p.hireNumber} {fullName(p)}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" size={16} className="ft-select__chevron pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-ink-3" />
      </div>
    </div>
  )
}

/** Where this workspace lives, at the foot of the account menu. */
function SavedNote() {
  const text = useSyncStatus((s) => {
    if (s.mode !== 'server') return 'Saved in this browser only'
    if (s.hold) return 'Saved in this browser; syncing is paused'
    // Only states that last: 'syncing' passes in under a second after every edit, so it never changes the note.
    const stuck = s.status === 'signed_out' || s.status === 'offline' || s.status === 'error'
    if (stuck && s.pendingEdits + s.rejected > 0) return 'Saved in this browser; changes wait to sync'
    if (s.rejected > 0) return 'Saved in this browser; some changes need attention'
    return 'Saved in this browser and on your server'
  })
  // Not connected, on a page a server answered for: say where to sign in, or that an empty server waits
  // for this workspace. Asked on every page the server served, sample or not (a founder who started fresh
  // here keeps the pointer after a reload). Text only: the banners carry the 40px actions.
  const local = useSyncStatus((s) => s.mode !== 'server')
  const sample = useDB((s) => s.db.meta.sample)
  const server = useServerHere(local && isServedPage())
  const hint =
    !local || !server
      ? ''
      : !server.signedIn
        ? '. A server is available here: sign in under Settings, Server'
        : !server.empty
          ? ''
          : sample
            ? '. Your server is empty: start fresh or import your company, then upload it'
            : '. Your server is empty: upload this workspace under Settings, Server'
  return (
    <p className="ft-rail__note px-2 text-[12px] text-ink-3">
      {text}
      {hint}
    </p>
  )
}

const accountRow = 'ft-accountrow flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-[15px] font-semibold text-ink hover:bg-surface-2'

function RowBody({ icon, children, side, warn }: { icon: IconName; children: ReactNode; side?: string; warn?: boolean }) {
  return (
    <>
      <Icon name={icon} size={18} className="shrink-0 text-ink-3" />
      <span className="flex-1">{children}</span>
      {side && <span className={cx('text-[13px]', warn ? 'font-semibold text-warn' : 'font-normal text-ink-3')}>{side}</span>}
    </>
  )
}

/** The profile button and what it opens. */
export function AccountMenu() {
  const viewer = useViewer()
  const route = useRoute()
  const dev = useDevNav()
  const backup = useBackupAge()
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<'display' | 'shortcuts' | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const admin = viewer.role === 'admin'
  const name = viewer.person ? fullName(viewer.person) : 'Your account'

  const close = () => {
    setOpen(false)
    trigger.current?.focus()
  }
  useEscape(close, open)
  useEffect(() => setOpen(false), [route.raw])
  useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLElement>('a[href],button')?.focus({ preventScroll: true })
    const outside = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [open])

  /** Focus goes back to the profile button first, so closing the dialog returns there. */
  const show = (d: 'display' | 'shortcuts') => {
    close()
    setDialog(d)
  }

  return (
    <div
      ref={wrap}
      className="relative shrink-0"
      // Tabbing past the last item closes the menu.
      onBlur={(e) => e.relatedTarget && !wrap.current?.contains(e.relatedTarget as Node) && setOpen(false)}
    >
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`${name}, your account`}
        title="Your account"
        onClick={() => setOpen((o) => !o)}
        className={cx('ft-accountbtn inline-flex h-11 w-11 items-center justify-center rounded-full text-[14px] font-bold', open ? 'ft-accountbtn--open bg-accent text-accent-ink' : 'bg-accent-soft text-accent-soft-ink hover:opacity-90')}
      >
        {initials(name)}
      </button>
      {open && (
        <div
          ref={panel}
          id={panelId}
          role="dialog"
          aria-label="Your account"
          className="ft-menu ft-account absolute top-full right-0 z-40 mt-2 flex max-h-[calc(100dvh-5.5rem)] w-[300px] max-w-[calc(100cqw-1.5rem)] flex-col gap-2 overflow-y-auto rounded-2xl border border-line bg-surface p-3 shadow-pop"
        >
          <div className="flex items-center gap-3 px-2 pt-1">
            {viewer.person && <Avatar name={name} size={36} />}
            <div className="min-w-0">
              <div className="truncate text-[16px] font-bold text-ink">{name}</div>
              {viewer.person?.title && <div className="truncate text-[13px] text-ink-3">{viewer.person.title}</div>}
            </div>
          </div>
          <ul className="border-t border-line pt-2">
            {viewer.role !== 'employee' && (
              <li>
                <a href={links.me()} className={accountRow}>
                  <RowBody icon="user" side="My own page">
                    Me
                  </RowBody>
                </a>
              </li>
            )}
            {admin && (
              <li>
                <a href={links.settings()} className={accountRow}>
                  <RowBody icon="settings">Settings</RowBody>
                </a>
              </li>
            )}
            <li>
              <button type="button" onClick={() => show('display')} className={accountRow}>
                <RowBody icon="monitor">Display options</RowBody>
              </button>
            </li>
            <li>
              <button type="button" onClick={() => show('shortcuts')} className={accountRow}>
                <RowBody icon="info" side="?">
                  Keyboard shortcuts
                </RowBody>
              </button>
            </li>
            {admin && (
              <li>
                <a href={links.settings('data')} title={backup.title} className={accountRow}>
                  <RowBody icon="download" side={backup.text} warn={backup.stale}>
                    Backup
                  </RowBody>
                </a>
              </li>
            )}
            {dev.map((d) => (
              <li key={d.view}>
                <a href={d.href} className={accountRow}>
                  <RowBody icon={d.icon}>{d.label}</RowBody>
                </a>
              </li>
            ))}
          </ul>
          <ViewAsControl />
          <SavedNote />
        </div>
      )}
      <DisplayDialog open={dialog === 'display'} onClose={() => setDialog(null)} />
      <ShortcutDialog open={dialog === 'shortcuts'} onOpen={() => setDialog('shortcuts')} onClose={() => setDialog(null)} />
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// The bar
// ---------------------------------------------------------------------------------------------

/** Wide screens: one row, always in reach. */
export function WideTopBar() {
  return (
    <header className="ft-appbar sticky top-0 z-30 border-b border-line bg-paper px-6 xl:px-10">
      <div className="mx-auto flex h-16 w-full max-w-[1240px] items-center gap-3">
        <div className="max-w-[190px] min-w-0">
          <Brand />
        </div>
        <TabNav />
        <div className="ft-appbar__tools ml-auto flex shrink-0 items-center gap-0.5">
          {/* First in the row: the tools are right-aligned, so when its icon changes nothing else moves. */}
          <SyncChip compact className="mr-1 inline-flex" />
          <UndoButton />
          <SearchIconButton />
          <CalendarButton />
          <AskButton />
          <span className="mr-2 ml-1">
            <NewMenu />
          </span>
          <AccountMenu />
        </div>
      </div>
    </header>
  )
}

/** Phones and narrow windows: the tools that do not fit beside the company name, above the page. */
export function NarrowTools() {
  return (
    <div className="ft-header mb-5 flex items-center justify-end gap-1">
      <UndoButton />
      <CalendarButton />
      <AskButton />
      <NewMenu />
    </div>
  )
}
