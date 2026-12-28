// The top bar's calendar button goes to the calendar on Home. Whichever Home is showing (Admin, first hire
// kit or Hiring manager) puts HOME_CALENDAR_ID on its calendar's heading.
export const HOME_CALENDAR_ID = 'home-calendar'

/** Scrolls Home to its calendar and puts keyboard focus on the heading. */
export function revealHomeCalendar(): void {
  const el = document.getElementById(HOME_CALENDAR_ID)
  if (!el) return
  const quiet = document.documentElement.hasAttribute('data-reduced-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.setAttribute('tabindex', '-1')
  // A heading is not a control: it is announced, but needs no focus ring (styles.css).
  el.setAttribute('data-focus-target', '')
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'start', behavior: quiet ? 'auto' : 'smooth' })
}
