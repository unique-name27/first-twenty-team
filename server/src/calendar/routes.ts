// The private calendar link: GET/POST/DELETE /api/calendar-link for the signed-in login, and the address it
// makes, GET /api/calendar/<token>.ics, which a calendar app reads with no sign-in (the token is the secret).
//
// One way, out only. The file is the Calendar page's own list for an admin, through the same export as
// 'Import or export' (src/features/calendar/logic.ts), so it can never say more than the page's file: time off
// is only 'out', and no leave, training or exit names anyone.
//
// Calendar apps ask again every few hours, from addresses many people share, and working a company's calendar
// out reads all its records. So a file is kept until the company's records or the day change, and misses are
// worked out one at a time.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { viewerPerson } from '../../../src/domain/people'
import type { DB } from '../../../src/domain/types'
import { calendarItems, exportICS } from '../../../src/features/calendar/logic'
import { addDays, type ISODate, pacificDateOf } from '../../../src/lib/dates'
import { ALL_BUT_ACTIVITY, WorkspaceReader } from '../assistant/reader'
import { type AddressLimits, AddressRateLimiter, type AuthUser, clientAddressKey } from '../auth'
import type { Config } from '../config'
import type { Db } from '../db'
import { calendarLinkOf, type CalendarTarget, calendarTarget, createCalendarLink, deleteCalendarLink } from './links'

/** How far ahead the link goes, the same as the page's file. */
export const FEED_DAYS = 90
/** Reads per address per 15 minutes. Tokens are 256 random bits; this spares the server, not the secret. */
export const CALENDAR_READ_LIMITS: AddressLimits = { windowMs: 15 * 60_000, perAddress: 120, global: Number.POSITIVE_INFINITY, maxKeys: 50_000 }
/** Companies whose file is kept in memory at once (the one read longest ago goes first). */
const MAX_KEPT = 50
/** Files being worked out or waiting for it; past that a calendar app is told to come back. */
const MAX_WAITING = 20

/** A company's dates as a calendar file, as an admin sees them on `date`. */
export function calendarFile(db: DB, date: ISODate): string {
  const person = viewerPerson(db, 'admin', null)
  const viewer = { role: 'admin' as const, person, personId: person?.id ?? null }
  return exportICS(calendarItems(db, viewer, date, date, addDays(date, FEED_DAYS)), db.company.name)
}

type Options = {
  db: Db
  config: Config
  requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>
  currentUser: (request: FastifyRequest) => AuthUser
  limiter: AddressRateLimiter
  now?: () => Date
}

export function registerCalendarRoutes(api: FastifyInstance, { db, config, requireAuth, currentUser, limiter, now = () => new Date() }: Options): void {
  const authed = { onRequest: requireAuth }
  const small = { ...authed, bodyLimit: 1024 }

  const refuseRole = (request: FastifyRequest, reply: FastifyReply): boolean => {
    if (currentUser(request).role === 'admin') return false
    void reply.code(403).send({ error: 'forbidden', detail: 'Only an admin can have a calendar link.' })
    return true
  }

  api.get('/calendar-link', authed, async (request, reply) => {
    if (refuseRole(request, reply)) return reply
    return { link: await calendarLinkOf(db, currentUser(request).id) }
  })

  api.post('/calendar-link', small, async (request, reply) => {
    if (refuseRole(request, reply)) return reply
    const user = currentUser(request)
    const link = await createCalendarLink(db, user.id)
    const origin = config.publicOrigin ?? `${request.protocol}://${request.host}`
    request.log.info({ userId: user.id, workspaceId: user.workspaceId }, 'calendar link created')
    return reply.code(201).send({ url: `${origin}/api/calendar/${link.token}.ics`, createdAt: link.createdAt })
  })

  // Turned off is the same answer whether or not there was one: either way it is off now.
  api.delete('/calendar-link', small, async (request, reply) => {
    if (refuseRole(request, reply)) return reply
    const user = currentUser(request)
    if (await deleteCalendarLink(db, user.id)) request.log.info({ userId: user.id, workspaceId: user.workspaceId }, 'calendar link turned off')
    return reply.code(204).send()
  })

  const kept = new Map<string, { key: string; file: string }>()
  let waiting = 0
  let last: Promise<unknown> = Promise.resolve()

  /** The company's file, or null when too many are waiting. */
  async function fileFor(target: CalendarTarget): Promise<string | null> {
    const date = pacificDateOf(now().toISOString())
    const key = `${target.lastSeq}|${date}`
    const hit = () => {
      const k = kept.get(target.workspaceId)
      return k?.key === key ? k.file : null
    }
    const ready = hit()
    if (ready !== null) return ready
    if (waiting >= MAX_WAITING) return null
    waiting += 1
    const mine = last.then(async () => {
      // Someone ahead in the line may have asked for the same one.
      const made = hit()
      if (made !== null) return made
      const file = calendarFile(await new WorkspaceReader(db, target.workspaceId).read(ALL_BUT_ACTIVITY), date)
      kept.delete(target.workspaceId)
      kept.set(target.workspaceId, { key, file })
      if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!)
      return file
    })
    last = mine.catch(() => undefined)
    try {
      return await mine
    } finally {
      waiting -= 1
    }
  }

  const busy = (reply: FastifyReply, status: number, retryAfter: number) => reply.code(status).header('Retry-After', String(retryAfter)).send({ error: status === 429 ? 'rate_limited' : 'busy', retryAfter })

  api.get('/calendar/:file', async (request, reply) => {
    const limit = limiter.begin(clientAddressKey(request.ip))
    if (!limit.ok) return busy(reply, 429, limit.retryAfter)
    const name = (request.params as { file?: string }).file ?? ''
    const target = name.endsWith('.ics') ? await calendarTarget(db, name.slice(0, -4)) : null
    if (!target) return reply.code(404).send({ error: 'not_found' })
    const file = await fileFor(target)
    if (file === null) return busy(reply, 503, 60)
    return reply.type('text/calendar; charset=utf-8').header('Content-Disposition', 'inline; filename="first-twenty.ics"').send(file)
  })
}
