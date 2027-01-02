import { describe, expect, it } from 'vitest'
import { buildICS } from './ics'
import { readICS } from './icsRead'

const RANGE = { from: '2026-10-01', to: '2026-12-31' }
const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e.trim().split('\n').map((l) => l.trim()), 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n')
const read = (text: string, zone = 'America/Chicago') => {
  const r = readICS(text, RANGE, zone)
  if (!r.ok) throw new Error(r.reason)
  return r
}
const days = (rule: string, start = '20261005T090000') => read(cal(`UID:1\nSUMMARY:x\nDTSTART:${start}\nDTEND:${start.slice(0, 9)}100000\nRRULE:${rule}`)).events.map((e) => e.from)

describe('readICS', () => {
  it('reads what this app writes', () => {
    const text = buildICS([{ uid: 'a', title: 'Lunch, with; commas', date: '2026-10-12', endDate: '2026-10-15' }, { uid: 'b', title: 'Call', start: '2026-10-13T17:00:00.000Z', end: '2026-10-13T17:30:00.000Z' }])
    expect(read(text).events).toEqual([
      { title: 'Lunch, with; commas', from: '2026-10-12', to: '2026-10-14' },
      { title: 'Call', from: '2026-10-13', to: '2026-10-13', start: '2026-10-13T17:00:00.000Z', end: '2026-10-13T17:30:00.000Z' },
    ])
  })

  it('keeps titles and times only', () => {
    const r = read(cal('UID:1\nSUMMARY:Dentist\nDESCRIPTION:private note\nLOCATION:12 Main St\nATTENDEE:mailto:ann@example.com\nDTSTART;VALUE=DATE:20261012'))
    expect(JSON.stringify(r)).not.toMatch(/private note|Main St|example\.com/)
  })

  it('understands zones, Windows zone names and quoted ones', () => {
    for (const tz of ['America/New_York', 'Eastern Standard Time', '"America/New_York"']) {
      const [e] = read(cal(`UID:1\nSUMMARY:x\nDTSTART;TZID=${tz}:20261012T090000\nDTEND;TZID=${tz}:20261012T100000`)).events
      expect(e.start).toBe('2026-10-12T13:00:00.000Z')
    }
  })

  it('puts an event on the day it is for the reader, and not on the day after midnight', () => {
    const text = cal('UID:1\nSUMMARY:x\nDTSTART:20261013T020000Z\nDTEND:20261013T050000Z')
    expect(read(text).events[0]).toMatchObject({ from: '2026-10-12', to: '2026-10-12' })
  })

  it('keeps the same clock time across a clock change', () => {
    const r = read(cal('UID:1\nSUMMARY:x\nDTSTART;TZID=America/Chicago:20261026T090000\nDTEND;TZID=America/Chicago:20261026T100000\nRRULE:FREQ=WEEKLY;COUNT=2'))
    expect(r.events.map((e) => e.start)).toEqual(['2026-10-26T14:00:00.000Z', '2026-11-02T15:00:00.000Z'])
  })

  it('works out the common repeats', () => {
    expect(days('FREQ=DAILY;COUNT=3')).toEqual(['2026-10-05', '2026-10-06', '2026-10-07'])
    expect(days('FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261014T235959Z')).toEqual(['2026-10-05', '2026-10-07', '2026-10-12', '2026-10-14'])
    expect(days('FREQ=WEEKLY;INTERVAL=2;COUNT=3')).toEqual(['2026-10-05', '2026-10-19', '2026-11-02'])
    expect(days('FREQ=MONTHLY;BYDAY=1MO')).toEqual(['2026-10-05', '2026-11-02', '2026-12-07'])
    expect(days('FREQ=MONTHLY;BYDAY=-1FR', '20261030T090000')).toEqual(['2026-10-30', '2026-11-27', '2026-12-25'])
    expect(days('FREQ=MONTHLY', '20261031T090000')).toEqual(['2026-10-31', '2026-12-31'])
    expect(days('FREQ=YEARLY', '20201101T090000')).toEqual(['2026-11-01'])
  })

  it('leaves out skipped, moved and cancelled dates', () => {
    const r = read(
      cal(
        'UID:1\nSUMMARY:Standup\nDTSTART:20261005T150000Z\nDTEND:20261005T153000Z\nRRULE:FREQ=DAILY;COUNT=4\nEXDATE:20261006T150000Z',
        'UID:1\nSUMMARY:Standup moved\nRECURRENCE-ID:20261007T150000Z\nDTSTART:20261009T180000Z\nDTEND:20261009T183000Z',
        'UID:2\nSUMMARY:Off\nSTATUS:CANCELLED\nDTSTART:20261005T150000Z',
      ),
    )
    expect(r.events.map((e) => [e.from, e.title])).toEqual([
      ['2026-10-05', 'Standup'],
      ['2026-10-08', 'Standup'],
      ['2026-10-09', 'Standup moved'],
    ])
  })

  it('shows a rule it does not know once, and says so', () => {
    const r = read(cal('UID:1\nSUMMARY:x\nDTSTART:20261005T090000\nRRULE:FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=1'))
    expect(r.events).toHaveLength(1)
    expect(r.simplified).toBe(1)
  })

  it('ignores a reminder inside an event, and refuses a file that is not a calendar', () => {
    expect(read(cal('UID:1\nSUMMARY:Real\nDTSTART:20261005T090000\nBEGIN:VALARM\nSUMMARY:Alarm\nEND:VALARM')).events[0].title).toBe('Real')
    expect(readICS('name,date', RANGE).ok).toBe(false)
  })
})
