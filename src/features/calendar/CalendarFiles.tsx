// 'Import or export': the calendar's dates as a file for Google, Outlook or Apple Calendar, or as a private link
// those apps read by themselves (CalendarLink.tsx), and a person's own calendar brought in from a file. The files
// are copies of a moment, and the words say so.
import { useRef, useState } from 'react'
import { addDays, fmtShort, type ISODate } from '@/lib/dates'
import { copyText, downloadFile } from '@/lib/files'
import { plural } from '@/lib/format'
import { Button, Checkbox, Field, Modal, toast } from '@/ui'
import { CalendarLink } from './CalendarLink'
import { type CalendarItem, exportICS } from './logic'
import { bringIn, type MyCalendar, saveMine } from './mine'

/** How far ahead an export goes. */
export const EXPORT_DAYS = 90
const MAX_BYTES = 10_000_000

type Props = {
  open: boolean
  onClose: () => void
  date: ISODate
  companyName: string
  /** What an export holds: today on, the kinds switched on above the calendar. */
  items: CalendarItem[]
  mine: MyCalendar | null
  onMine: (c: MyCalendar | null) => void
}

export function CalendarFiles({ open, onClose, date, companyName, items, mine, onMine }: Props) {
  const [busyOnly, setBusyOnly] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const file = () => exportICS(items, companyName)

  const read = async (f: File | undefined) => {
    if (!f) return
    setError('')
    try {
      if (f.size > MAX_BYTES) return setError('That file is too big. Export one calendar at a time.')
      const r = bringIn(await f.text(), f.name, date, busyOnly)
      if (!r.ok) return setError(r.reason)
      if (!saveMine(r.calendar)) return setError('This browser has no room to keep it. Try a smaller calendar.')
      onMine(r.calendar)
      const notes = [r.simplified ? `${plural(r.simplified, 'repeating event')} shows only its first date` : '', r.capped ? 'the file was long, so only the first part is here' : ''].filter(Boolean)
      toast({ text: `${plural(r.calendar.events.length, 'event')} added to your calendar${notes.length ? `. Note: ${notes.join(', and ')}.` : ''}` })
    } catch {
      setError('That file could not be read. Export it again and try once more.')
    } finally {
      if (input.current) input.current.value = ''
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Import or export" width={600}>
      <section aria-labelledby="cal-out">
        <h3 id="cal-out" className="text-[16px] font-bold text-ink">
          Add these dates to your calendar
        </h3>
        <p className="mt-1 text-[14.5px] text-ink-2">
          {items.length ? `${plural(items.length, 'date')} from today to ${fmtShort(addDays(date, EXPORT_DAYS))}, for the types switched on above the calendar.` : 'Nothing to export. Switch a type back on above the calendar.'}
        </p>
        <p className="mt-2 text-[14.5px] text-ink-2">
          Import the file in Google Calendar, Outlook or Apple Calendar. Teams shows your Outlook calendar. It is a copy: later changes here do not reach it, and it can hold candidate and employee names, so add it only to a work calendar.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="primary"
            icon="download"
            disabled={!items.length}
            onClick={() => {
              const ok = downloadFile('first-twenty-calendar.ics', file(), 'text/calendar;charset=utf-8')
              toast(ok ? { text: 'Calendar file downloaded' } : { text: 'Download blocked here. Use Copy instead.', tone: 'bad' })
            }}
          >
            Download calendar file
          </Button>
          <Button
            icon="copy"
            disabled={!items.length}
            onClick={async () => {
              const ok = await copyText(file())
              toast(ok ? { text: 'Calendar file copied' } : { text: 'Copy blocked here', tone: 'bad' })
            }}
          >
            Copy
          </Button>
        </div>
      </section>
      <CalendarLink />
      <section aria-labelledby="cal-in" className="mt-6 border-t border-line pt-5">
        <h3 id="cal-in" className="text-[16px] font-bold text-ink">
          Bring in your own calendar
        </h3>
        <p className="mt-1 text-[14.5px] text-ink-2">See your own events beside the company's. They stay in this browser: teammates never see them, and they are not sent anywhere.</p>
        {mine && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-strong px-4 py-3">
            <p className="min-w-0 text-[14.5px] break-words text-ink">
              <span className="font-semibold">{mine.name}</span>, {plural(mine.events.length, 'event')}, added {fmtShort(mine.addedOn)}
            </p>
            <Button
              onClick={() => {
                saveMine(null)
                onMine(null)
                input.current?.focus()
                toast({ text: 'Your calendar was removed' })
              }}
            >
              Remove
            </Button>
          </div>
        )}
        <Checkbox className="mt-3" checked={busyOnly} onChange={setBusyOnly} label="Show my events as Busy" description="Choose this before the file. Titles are then never kept." />
        <Field className="mt-3" label={mine ? 'Replace it with a newer file' : 'Calendar file'} hint="A file ending in .ics, exported from your calendar app." error={error || undefined}>
          {(id, hint) => (
            <input
              id={id}
              ref={input}
              type="file"
              accept=".ics,text/calendar"
              aria-describedby={hint}
              onChange={(e) => void read(e.target.files?.[0])}
              className="block w-full rounded-lg border border-line-strong bg-surface p-2 text-[14.5px] text-ink file:mr-3 file:h-10 file:cursor-pointer file:rounded-lg file:border-0 file:bg-surface-2 file:px-4 file:font-semibold file:text-ink hover:file:bg-surface-3"
            />
          )}
        </Field>
      </section>
    </Modal>
  )
}
