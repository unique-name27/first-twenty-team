// A person's own calendar, brought in from a file. It stays in this browser: it is not part of the company's
// data, so it is never synced to a server, put in a backup or read by the assistant. 'Sign out and remove
// data' clears it with the app's other keys.
import { addDays, type ISODate } from '@/lib/dates'
import { type ReadEvent, readICS } from '@/lib/icsRead'
import type { CalendarItem } from './logic'

const KEY = 'first-twenty:my-calendar:v1'
/** How much of the file is kept: a month back and a year ahead. */
const BACK_DAYS = 31
const AHEAD_DAYS = 366

export type MyCalendar = { name: string; addedOn: ISODate; events: ReadEvent[] }
export type BringIn = { ok: true; calendar: MyCalendar; simplified: number; capped: boolean } | { ok: false; reason: string }

/** Reads a file. With `busyOnly` the titles are dropped here, so they are never stored. */
export function bringIn(text: string, name: string, date: ISODate, busyOnly: boolean): BringIn {
  const r = readICS(text, { from: addDays(date, -BACK_DAYS), to: addDays(date, AHEAD_DAYS) })
  if (!r.ok) return r
  if (!r.events.length) return { ok: false, reason: 'That file has no events from the last month or the year ahead.' }
  return { ok: true, simplified: r.simplified, capped: r.capped, calendar: { name, addedOn: date, events: busyOnly ? r.events.map((e) => ({ ...e, title: 'Busy' })) : r.events } }
}

export function loadMine(): MyCalendar | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as MyCalendar | null
    return c && Array.isArray(c.events) ? c : null
  } catch {
    return null
  }
}

/** False when the browser has no room or keeps no storage. */
export function saveMine(c: MyCalendar | null): boolean {
  try {
    if (c) localStorage.setItem(KEY, JSON.stringify(c))
    else localStorage.removeItem(KEY)
    return true
  } catch {
    return false
  }
}

/** '9:00 AM' on this computer's clock. */
function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

export function myItems(c: MyCalendar | null, from: ISODate, to: ISODate): CalendarItem[] {
  return (c?.events ?? []).flatMap((e, i): CalendarItem[] =>
    e.to < from || e.from > to
      ? []
      : [
          {
            key: `mine-${i}`,
            kind: 'mine',
            section: null,
            from: e.from,
            to: e.to,
            title: e.title,
            short: e.start ? `${clock(e.start)} ${e.title}` : e.title,
            detail: `${e.start && e.end ? `${clock(e.start)} to ${clock(e.end)}` : 'All day'}, only you see this`,
          },
        ],
  )
}
