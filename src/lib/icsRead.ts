// Reads a calendar file (.ics) from Google Calendar, Outlook or Apple Calendar: the title and the time of each
// event in a range of days, repeats worked out. Everything else in the file (notes, places, guests, links) is
// never read into the result. Pure: the range and the zone to show times in are parameters.
import { addDays, type ISODate } from './dates'

export type ReadEvent = {
  title: string
  from: ISODate
  /** Last day, the same as `from` for most events. */
  to: ISODate
  /** Start and end for a timed event; an all-day event has neither. */
  start?: string
  end?: string
}
/** `simplified` counts repeating events whose rule is not understood: only their first date is in the list. */
export type ReadResult = { ok: true; events: ReadEvent[]; simplified: number; capped: boolean } | { ok: false; reason: string }

/** More than a busy person's year, and few enough to keep in browser storage. */
export const MAX_EVENTS = 3000
/** Stops a rule that would repeat forever outside the range. */
const MAX_STEPS = 20_000

type Wall = { y: number; m: number; d: number; h: number; mi: number }
type When = { wall: Wall; allDay: boolean; zone: string | undefined }
type Prop = { params: Record<string, string>; value: string }

/** Outlook writes Windows zone names. The common ones here; any other reads as this computer's own zone. */
const WINDOWS_ZONES: Record<string, string> = {
  'Pacific Standard Time': 'America/Los_Angeles',
  'Mountain Standard Time': 'America/Denver',
  'US Mountain Standard Time': 'America/Phoenix',
  'Central Standard Time': 'America/Chicago',
  'Eastern Standard Time': 'America/New_York',
  'Alaskan Standard Time': 'America/Anchorage',
  'Hawaiian Standard Time': 'Pacific/Honolulu',
  'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'India Standard Time': 'Asia/Kolkata',
  'China Standard Time': 'Asia/Shanghai',
  'Korea Standard Time': 'Asia/Seoul',
  'Tokyo Standard Time': 'Asia/Tokyo',
  UTC: 'UTC',
}
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const pad = (n: number) => String(n).padStart(2, '0')
const dayOf = (w: Wall): ISODate => `${w.y}-${pad(w.m)}-${pad(w.d)}`
const utcDay = (w: Wall) => new Date(Date.UTC(w.y, w.m - 1, w.d))
const onDay = (w: Wall, t: Date): Wall => ({ ...w, y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() })
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

/** The clock on the wall in a zone at an instant (undefined: this computer's zone). */
function wallAt(ms: number, zone: string | undefined): Wall {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(ms)
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  return { y: n('year'), m: n('month'), d: n('day'), h: n('hour'), mi: n('minute') }
}

function instant(w: Wall, zone: string | undefined): number {
  const asUTC = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi)
  let t = asUTC
  // Twice, so a time just after a clock change settles on the right offset.
  for (let i = 0; i < 2; i++) {
    const at = wallAt(t, zone)
    t += asUTC - Date.UTC(at.y, at.m - 1, at.d, at.h, at.mi)
  }
  return t
}

function zoneOf(name: string | undefined): string | undefined {
  if (!name) return undefined
  const id = WINDOWS_ZONES[name] ?? name
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: id })
    return id
  } catch {
    return undefined
  }
}

function readWhen(p: Prop | undefined): When | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}(Z)?)?$/.exec(p?.value.trim() ?? '')
  if (!p || !m) return null
  const wall = { y: +m[1], m: +m[2], d: +m[3], h: +(m[4] ?? 0), mi: +(m[5] ?? 0) }
  if (wall.m < 1 || wall.m > 12 || wall.d < 1 || wall.d > daysIn(wall.y, wall.m) || wall.h > 23 || wall.mi > 59) return null
  return { wall, allDay: m[4] === undefined, zone: m[6] ? 'UTC' : zoneOf(p.params.TZID) }
}

const unescape = (s: string) => s.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? ' ' : c)).trim()

function readProp(line: string): (Prop & { name: string }) | null {
  // The first colon outside quotes ends the name: TZID="America/New_York":2026...
  const m = /^([A-Za-z-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:]*))*):(.*)$/.exec(line)
  if (!m) return null
  const params: Record<string, string> = {}
  for (const [, k, v] of m[2].matchAll(/;([^=;:]+)=("[^"]*"|[^;:]*)/g)) params[k.toUpperCase()] = v.replace(/^"|"$/g, '')
  return { name: m[1].toUpperCase(), params, value: m[3] }
}

/** 'PT1H30M' or 'P2D' in minutes. */
function minutes(duration: string): number {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(duration.trim())
  return m ? (+(m[1] ?? 0) * 7 + +(m[2] ?? 0)) * 1440 + +(m[3] ?? 0) * 60 + +(m[4] ?? 0) : 0
}

/** The dates a rule gives up to `last`, the first one included. Null when the rule is not one of the common kinds. */
function repeats(first: Wall, rule: string, last: ISODate): Wall[] | null {
  const r = Object.fromEntries(rule.split(';').map((p) => p.split('=') as [string, string]))
  const every = Math.max(1, Number(r.INTERVAL) || 1)
  const count = Number(r.COUNT) || Infinity
  const until = r.UNTIL ? `${r.UNTIL.slice(0, 4)}-${r.UNTIL.slice(4, 6)}-${r.UNTIL.slice(6, 8)}` : last
  const end = until < last ? until : last
  if (r.BYSETPOS || r.BYWEEKNO || r.BYYEARDAY || r.BYHOUR || r.BYMINUTE) return null
  const byDay = r.BYDAY?.split(',')
  const out: Wall[] = []
  let made = 0
  /** False once the rule is over. */
  const take = (w: Wall): boolean => {
    const day = dayOf(w)
    if (day < dayOf(first)) return true
    if (day > end || made >= count) return false
    made += 1
    out.push(w)
    return true
  }
  const start = utcDay(first)
  if (r.FREQ === 'DAILY') {
    if (r.BYMONTHDAY || r.BYMONTH || byDay?.some((x) => !DAYS.includes(x))) return null
    for (let i = 0; i < MAX_STEPS; i++) {
      const t = new Date(start.getTime() + i * every * 86_400_000)
      if (byDay && !byDay.includes(DAYS[t.getUTCDay()])) {
        if (dayOf(onDay(first, t)) > end) break
        continue
      }
      if (!take(onDay(first, t))) break
    }
    return out
  }
  if (r.FREQ === 'WEEKLY') {
    if (r.BYMONTH || byDay?.some((x) => !DAYS.includes(x))) return null
    const on = (byDay ?? [DAYS[start.getUTCDay()]]).map((x) => DAYS.indexOf(x))
    // Weeks start on Monday unless the file says Sunday: it matters for every second week.
    const weekStart = r.WKST === 'SU' ? 0 : 1
    const offset = (n: number) => (n - weekStart + 7) % 7
    const week0 = start.getTime() - offset(start.getUTCDay()) * 86_400_000
    const offsets = on.map(offset).sort((a, b) => a - b)
    for (let i = 0; i < MAX_STEPS; i++) for (const o of offsets) if (!take(onDay(first, new Date(week0 + (i * every * 7 + o) * 86_400_000)))) return out
    return out
  }
  if (r.FREQ === 'MONTHLY' || r.FREQ === 'YEARLY') {
    const nth = byDay?.length === 1 ? /^(-?[1-5])(SU|MO|TU|WE|TH|FR|SA)$/.exec(byDay[0]) : null
    if (byDay && !nth) return null
    if (r.BYMONTHDAY && Number(r.BYMONTHDAY) !== first.d) return null
    if (r.BYMONTH && (r.FREQ === 'MONTHLY' || Number(r.BYMONTH) !== first.m)) return null
    for (let i = 0; i < MAX_STEPS; i++) {
      const months = first.m - 1 + i * every * (r.FREQ === 'YEARLY' ? 12 : 1)
      const y = first.y + Math.floor(months / 12)
      const m = (months % 12) + 1
      if (`${y}-${pad(m)}-01` > end) break
      let d = first.d
      if (nth) {
        const want = DAYS.indexOf(nth[2])
        const n = Number(nth[1])
        const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
        const size = daysIn(y, m)
        const tail = new Date(Date.UTC(y, m - 1, size)).getUTCDay()
        d = n > 0 ? 1 + ((want - lead + 7) % 7) + (n - 1) * 7 : size - ((tail - want + 7) % 7) + (n + 1) * 7
      }
      // The 31st, or a fifth Friday, is skipped in a month without one.
      if (d < 1 || d > daysIn(y, m)) continue
      if (!take({ ...first, y, m, d })) break
    }
    return out
  }
  return null
}

/** Reads the events between two days. `zone` is for tests: people see times in their own computer's zone. */
export function readICS(text: string, range: { from: ISODate; to: ISODate }, zone?: string): ReadResult {
  if (!/BEGIN:VCALENDAR/i.test(text)) return { ok: false, reason: 'This is not a calendar file. Export one that ends in .ics from your calendar app.' }
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  const blocks: Array<Record<string, Prop[]>> = []
  let current: Record<string, Prop[]> | null = null
  let nested = 0
  for (const line of lines) {
    if (/^BEGIN:VEVENT\s*$/i.test(line)) {
      current = {}
      nested = 0
    } else if (/^END:VEVENT\s*$/i.test(line)) {
      if (current) blocks.push(current)
      current = null
    } else if (current) {
      // A reminder inside an event has properties of its own.
      if (/^BEGIN:/i.test(line)) nested += 1
      else if (/^END:/i.test(line)) nested -= 1
      else if (!nested) {
        const p = readProp(line)
        if (p) (current[p.name] ??= []).push(p)
      }
    }
  }

  const idOf = (w: When) => (w.allDay ? dayOf(w.wall) : String(instant(w.wall, w.zone ?? zone)))
  // One date of a repeating event that was moved or cancelled on its own.
  const moved = new Set<string>()
  for (const b of blocks) {
    const at = readWhen(b['RECURRENCE-ID']?.[0])
    if (at) moved.add(`${b.UID?.[0].value}|${idOf(at)}`)
  }

  const events: ReadEvent[] = []
  let simplified = 0
  for (const b of blocks) {
    const start = readWhen(b.DTSTART?.[0])
    if (!start || /^CANCELLED$/i.test(b.STATUS?.[0].value.trim() ?? '')) continue
    const end = readWhen(b.DTEND?.[0])
    const title = unescape(b.SUMMARY?.[0].value ?? '').slice(0, 200) || 'Busy'
    const from = instant(start.wall, start.zone ?? zone)
    const length = end ? Math.max(0, instant(end.wall, end.zone ?? zone) - from) : minutes(b.DURATION?.[0].value ?? '') * 60_000
    const days = start.allDay ? Math.max(1, Math.round((end ? utcDay(end.wall).getTime() - utcDay(start.wall).getTime() : length) / 86_400_000)) : 0

    let dates: Wall[] = [start.wall]
    const rule = b.RRULE?.[0].value
    if (rule && !b['RECURRENCE-ID']) {
      const all = repeats(start.wall, rule.toUpperCase().trim(), range.to)
      if (all) dates = all
      else simplified += 1
    }
    const skipped = new Set((b.EXDATE ?? []).flatMap((p) => p.value.split(',').flatMap((value) => readWhen({ ...p, value }) ?? [])).map(idOf))
    for (const wall of dates) {
      const id = idOf({ ...start, wall })
      if (skipped.has(id) || (!b['RECURRENCE-ID'] && moved.has(`${b.UID?.[0].value}|${id}`))) continue
      let e: ReadEvent
      if (start.allDay) e = { title, from: dayOf(wall), to: addDays(dayOf(wall), days - 1) }
      else {
        const s = instant(wall, start.zone ?? zone)
        // An event that ends at midnight is not on the next day.
        e = { title, from: dayOf(wallAt(s, zone)), to: dayOf(wallAt(Math.max(s, s + length - 1), zone)), start: new Date(s).toISOString(), end: new Date(s + length).toISOString() }
      }
      if (e.to >= range.from && e.from <= range.to) events.push(e)
    }
  }
  events.sort((a, b) => a.from.localeCompare(b.from) || (a.start ?? '').localeCompare(b.start ?? ''))
  return { ok: true, events: events.slice(0, MAX_EVENTS), simplified, capped: events.length > MAX_EVENTS }
}
