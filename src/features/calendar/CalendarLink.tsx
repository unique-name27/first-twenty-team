// 'Keep your calendar up to date': the signed-in admin's private link, which Google, Outlook or Apple Calendar
// reads by itself. One way: dates go out, nothing comes back. The server shows the link once (it keeps a hash).
import { useEffect, useId, useState } from 'react'
import { links } from '@/app/router'
import { fmtShort, toISODate } from '@/lib/dates'
import { copyText } from '@/lib/files'
import { calendarLink, createCalendarLink, deleteCalendarLink, useServerAccount, useSyncStatus } from '@/sync'
import { Button, Field, TextInput, toast } from '@/ui'

type State = { createdAt: string | null; url?: string }

export function CalendarLink() {
  const connected = useSyncStatus((s) => s.mode === 'server')
  const account = useServerAccount(connected)
  const admin = account?.role === 'admin'
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inputId = `cal-link-${useId().replace(/:/g, '')}`

  useEffect(() => {
    if (!admin) return
    let gone = false
    void calendarLink().then((r) => {
      if (gone) return
      if (r.ok) setState({ createdAt: r.createdAt })
      else setError(r.message)
    })
    return () => {
      gone = true
    }
  }, [admin])

  // A login that cannot have one is not told about it.
  if (connected && account && !admin) return null

  const make = async () => {
    setBusy(true)
    const r = await createCalendarLink()
    setBusy(false)
    if (!r.ok) return setError(r.message)
    setError('')
    setState({ createdAt: r.createdAt, url: r.url })
    setTimeout(() => {
      const el = document.getElementById(inputId) as HTMLInputElement | null
      el?.focus()
      el?.select()
    }, 30)
  }

  const turnOff = async () => {
    setBusy(true)
    const r = await deleteCalendarLink()
    setBusy(false)
    if (!r.ok) return setError(r.message)
    setError('')
    setState({ createdAt: null })
    toast({ text: 'Calendar link turned off. It no longer works.' })
    setTimeout(() => document.getElementById('cal-link')?.focus(), 30)
  }

  return (
    <section aria-labelledby="cal-link" className="mt-6 border-t border-line pt-5">
      <h3 id="cal-link" tabIndex={-1} className="text-[16px] font-bold text-ink">
        Keep your calendar up to date
      </h3>
      <p className="mt-1 text-[14.5px] text-ink-2">
        Add a private link to your calendar app once, and it shows the next 90 days by itself. It holds every type of date. Changes here reach it when the app checks again, often a few hours later. Changes there never come back here.
      </p>
      {!connected ? (
        <p className="mt-2 text-[14.5px] text-ink-2">
          The link needs the server.{' '}
          <a href={links.settings('server')} className="ft-link font-semibold text-accent underline">
            Connect in Settings
          </a>
        </p>
      ) : (
        <>
          {state?.url && (
            <div className="mt-3">
              <Field label="Your private link" hint="Copy it now: it is shown only once. Anyone who has it can see these dates and names, so treat it like a password.">
                {(_id, hint) => <TextInput id={inputId} readOnly value={state.url ?? ''} aria-describedby={hint} aria-label="Your private link" onFocus={(e) => e.currentTarget.select()} />}
              </Field>
              <ul className="mt-3 list-disc pl-5 text-[14.5px] text-ink-2">
                <li>Google Calendar, on a computer: Other calendars, plus sign, From URL.</li>
                <li>Outlook: Add calendar, Subscribe from web.</li>
                <li>Apple Calendar: File, New Calendar Subscription.</li>
              </ul>
            </div>
          )}
          {state?.createdAt && !state.url && <p className="mt-2 text-[14.5px] text-ink">You have a link, made {fmtShort(toISODate(new Date(state.createdAt)))}. To see one again, make a new link. The old one then stops working.</p>}
          {error && (
            <p role="alert" className="mt-2 text-[14.5px] font-semibold text-bad">
              {error}
            </p>
          )}
          {state && (
            <div className="mt-3 flex flex-wrap gap-2">
              {state.url && (
                <Button
                  variant="primary"
                  icon="copy"
                  onClick={async () => {
                    const ok = await copyText(state.url ?? '')
                    toast(ok ? { text: 'Calendar link copied' } : { text: 'Copy blocked here. Select the link and copy it.', tone: 'bad' })
                  }}
                >
                  Copy link
                </Button>
              )}
              {!state.url && (
                <Button icon="link" disabled={busy} onClick={() => void make()}>
                  {state.createdAt ? 'Make a new link' : 'Make my link'}
                </Button>
              )}
              {state.createdAt && (
                <Button disabled={busy} onClick={() => void turnOff()}>
                  Turn off
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
