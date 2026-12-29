// App frame: the top bar (TopBar.tsx), the phone menu, the banners and the page. The headcount meter each
// look can draw its own way sits in the phone menu.
import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { headcountOn, incomingOn } from '@/domain/people'
import { plural } from '@/lib/format'
import { useShown } from '@/lib/useShown'
import { useDB } from '@/store/db'
import { usePrefs } from '@/store/prefs'
import { LOOKS } from '@/themes/registry'
import { cx, Icon, Tally, toast, useEscape, useFocusTrap } from '@/ui'
import { takeReloadNotice, useSyncStatus } from '@/sync'
import {
  PreviewBanner,
  SampleBanner,
  ServerHereBanner,
  SyncBanners,
  SyncChip,
  useBlurShortcut,
  useSearchShortcuts,
  useSyncStorageWarning,
} from './Header'
import { useDevBanner, useDevPage } from './devSlots'
import { activeNavKey, mainNav } from './nav'
import { links, useRoute } from './router'
import { AccountMenu, Brand, NarrowTools, SearchIconButton, WideTopBar } from './TopBar'
import { useViewer } from './useViewer'

function HeadcountBlock({ compact }: { compact?: boolean }) {
  const db = useDB((s) => s.db)
  const viewer = useViewer()
  const look = usePrefs((s) => s.look)
  const hc = headcountOn(db)
  const incoming = incomingOn(db).length
  // A look may draw the meter its own way (an odometer, a counter); the number and label above stay.
  const LookHeadcount = LOOKS[look].decor?.Headcount
  const body = (
    <>
      <div className="flex items-baseline gap-2">
        <span className="ft-headcount__value num font-display text-[30px] leading-none font-bold text-ink">{hc}</span>
        <span className="ft-headcount__label text-[13.5px] font-semibold text-ink-2">{hc === 1 ? 'employee' : 'employees'}</span>
        {incoming > 0 && <span className="ft-headcount__incoming ml-auto text-[12.5px] font-semibold text-accent">+{incoming} starting</span>}
      </div>
      <div className={cx('ft-headcount__meter mt-2.5', compact && 'mt-2')}>
        {LookHeadcount ? (
          <LookHeadcount count={hc} incoming={incoming} />
        ) : (
          <Tally count={hc} incoming={incoming} slots={20} size={compact ? 'sm' : 'md'} showScale />
        )}
      </div>
    </>
  )
  const cls = cx('ft-headcount', compact && 'ft-headcount--compact', 'block rounded-xl px-3 py-3')
  const title = 'Headcount as tally marks. Group edges at 5, 15 and 20 are where California and federal rules change.'
  return viewer.role === 'admin' ? (
    <a href={links.compliance('milestones')} className={cx(cls, 'transition-colors hover:bg-surface-2')} title={title}>
      {body}
    </a>
  ) : (
    <div className={cls} title={title}>
      {body}
    </div>
  )
}

function NavList({ onNavigate, autofocusActive }: { onNavigate?: () => void; autofocusActive?: boolean }) {
  const viewer = useViewer()
  const route = useRoute()
  // A development page (src/app/devSlots.ts) belongs to no section, so no item is current on it.
  const devPage = useDevPage(route.view)
  const active = devPage ? null : activeNavKey(route.view, viewer)
  return (
    <nav aria-label="Main" className="ft-nav">
      <ul className="flex flex-col gap-0.5">
        {mainNav(viewer).map((item) => {
          const on = item.key === active
          return (
            <li key={item.key}>
              <a
                href={item.href}
                onClick={onNavigate}
                aria-current={on ? 'page' : undefined}
                data-autofocus={autofocusActive && on ? true : undefined}
                className={cx(
                  'ft-navitem',
                  on && 'ft-navitem--active',
                  'flex h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-semibold transition-colors',
                  on ? 'bg-accent-soft text-accent-soft-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
                )}
              >
                <Icon name={item.icon} size={19} className="ft-navitem__icon" />
                {item.label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** The banner a development build shows beside the sync banners (src/app/devSlots.ts); nothing in a build. */
function DevBanner() {
  const Banner = useDevBanner()
  return Banner ? <Banner /> : null
}

function StorageWarning() {
  const ok = useDB((s) => s.storageOk)
  // Connected with changes waiting: the sync banner says the same thing for that case (keep the tab open).
  const syncWarns = useSyncStorageWarning()
  if (ok || syncWarns) return null
  return (
    <div role="alert" className="ft-banner ft-banner--storage mb-4 flex items-start gap-2 rounded-xl bg-warn-soft px-4 py-3 text-[14px] text-ink">
      <Icon name="alert" size={18} className="mt-0.5 shrink-0 text-warn" />
      <p>
        This browser is not saving changes (private window, full storage, or blocked site data). Download a backup from{' '}
        <a href={links.settings('data')} className="font-bold text-accent underline">
          Settings, Data
        </a>{' '}
        before you close this tab.
      </p>
    </div>
  )
}

/** The phone and narrow-window menu: a modal panel from the left with Escape and a focus trap. */
function MenuPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEscape(onClose, open)
  useFocusTrap(ref, open)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40">
      <div className="ft-scrim anim-fade absolute inset-0 bg-[var(--scrim)]" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        id="app-menu"
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className="ft-rail ft-rail--sheet anim-sheet absolute inset-y-0 left-0 flex w-[min(320px,88vw)] flex-col gap-3 overflow-y-auto bg-paper px-3 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] shadow-pop"
      >
        <div className="flex items-center justify-between">
          <Brand meta />
          <button
            type="button"
            aria-label="Close menu"
            onClick={onClose}
            className="ft-iconbtn ft-iconbtn--ghost inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-3 hover:bg-surface-2"
          >
            <Icon name="x" size={20} />
          </button>
        </div>
        <HeadcountBlock compact />
        <div data-overlay-body>
          <NavList onNavigate={onClose} autofocusActive />
        </div>
      </div>
    </div>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const probe = useRef<HTMLSpanElement>(null)
  const wide = useShown(probe)
  const route = useRoute()
  const db = useDB((s) => s.db)
  const look = usePrefs((s) => s.look)
  const hc = headcountOn(db)
  const decor = LOOKS[look].decor
  const LookBanner = decor?.Banner
  const LookFooter = decor?.Footer
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  // The compact sync chip shows in the phone top bar whenever this browser is connected.
  const syncShown = useSyncStatus((s) => s.mode === 'server')

  useEffect(() => setMenuOpen(false), [route.raw])
  useSearchShortcuts()
  useBlurShortcut()

  // A notice the page before a reload left (Sign out and remove data reloads before its toast is read).
  useEffect(() => {
    const notice = takeReloadNotice()
    if (notice) toast({ text: notice })
  }, [])

  return (
    <div className="ft-app flex min-h-full flex-col">
      {/* Shown at lg and up only: how useShown knows which bar to mount. */}
      <span ref={probe} aria-hidden className="hidden lg:block" />
      {wide ? (
        <WideTopBar />
      ) : (
        <div className="ft-topbar fixed inset-x-0 top-0 z-30 border-b border-line bg-paper pt-[env(safe-area-inset-top,0px)]">
          {/* With the sync chip in the row and under 20rem of width, tighter gaps leave the name more room. */}
          <div className={cx('flex h-14 items-center gap-1.5 px-3', syncShown && '@max-[20rem]/app:gap-1 @max-[20rem]/app:px-2')}>
            <button
              type="button"
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-controls="app-menu"
              aria-haspopup="dialog"
              onClick={() => setMenuOpen(true)}
              className="ft-iconbtn ft-iconbtn--ghost inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2"
            >
              <Icon name="menu" size={21} />
            </button>
            <div className="min-w-0 flex-1">
              <Brand narrow />
            </div>
            <span className="ft-topbar__count num hidden text-[13px] font-semibold text-ink-2 sm:inline">{plural(hc, 'employee')}</span>
            <SyncChip compact className="inline-flex" />
            <SearchIconButton />
            <AccountMenu />
          </div>
        </div>
      )}

      <MenuPanel open={menuOpen && !wide} onClose={closeMenu} />

      <main
        id="main"
        tabIndex={-1}
        className="ft-main w-full min-w-0 flex-1 px-4 pt-[calc(3.5rem+env(safe-area-inset-top,0px)+1rem)] pb-16 focus:outline-none sm:px-6 lg:px-10 lg:pt-6"
      >
        <div className="ft-main__inner mx-auto w-full max-w-[1240px]">
          {LookBanner && (
            <div className="ft-decor ft-decor--banner">
              <LookBanner />
            </div>
          )}
          {!wide && <NarrowTools />}
          <StorageWarning />
          <SyncBanners />
          <DevBanner />
          <PreviewBanner />
          <SampleBanner />
          <ServerHereBanner />
          {children}
          {LookFooter && (
            <div className="ft-decor ft-decor--footer">
              <LookFooter />
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
