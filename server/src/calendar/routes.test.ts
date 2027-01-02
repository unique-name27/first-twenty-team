// The private calendar link (routes.ts, links.ts): made, read with no sign-in, replaced, turned off, and what
// it can never say. Two companies on one in-memory database.
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildSampleDB, SAMPLE_ANCHOR } from '../../../src/data/seed'
import { AddressRateLimiter, hashToken, upsertAdmin } from '../auth'
import { TEST_SCRYPT_N } from '../config'
import type { Db } from '../db'
import { afterRestore } from '../repo'
import { ADMIN, createAdmin, CSRF, login, makeApp, makeTestDb, resetDb, signUp } from '../test/helpers'
import { WORKSPACE_ID } from '../sqlgen'

let db: Db
let app: FastifyInstance
let headers: Record<string, string>
let day = SAMPLE_ANCHOR

beforeAll(async () => {
  db = await makeTestDb()
})
afterAll(async () => {
  await db.close()
})
beforeEach(async () => {
  day = SAMPLE_ANCHOR
  await resetDb(db)
  await createAdmin(db)
  app = await makeApp(db, { signupMode: 'open', publicOrigin: 'https://hr.test' }, { calendarNow: () => new Date(`${day}T19:00:00.000Z`) })
  headers = { ...CSRF, cookie: await login(app) }
  const up = await app.inject({ method: 'PUT', url: '/api/workspace', headers, payload: { db: buildSampleDB() } })
  expect(up.statusCode).toBe(200)
})

const make = async (h = headers) => {
  const res = await app.inject({ method: 'POST', url: '/api/calendar-link', headers: h })
  expect(res.statusCode).toBe(201)
  return new URL(res.json().url as string).pathname
}
/** As a calendar app asks: no cookie, no header. */
const read = (url: string) => app.inject({ method: 'GET', url })

describe('the private calendar link', () => {
  it('is made once, read with no sign-in, and stored only as a hash', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/calendar-link', headers })).json()).toEqual({ link: null })
    const path = await make()
    const token = /^\/api\/calendar\/([A-Za-z0-9_-]{43})\.ics$/.exec(path)![1]
    const rows = (await db.query('SELECT * FROM calendar_links')).rows
    expect(rows).toMatchObject([{ token_hash: hashToken(token) }])
    expect(JSON.stringify(rows)).not.toContain(token)
    const status = (await app.inject({ method: 'GET', url: '/api/calendar-link', headers })).json()
    expect(status).toEqual({ link: { createdAt: expect.any(String) } })

    const res = await read(path)
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('text/calendar; charset=utf-8')
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(res.body).toContain('SUMMARY:Payday')
  })

  it('says who is out, never why, and no more than the page does', async () => {
    const body = (await read(await make())).body.replace(/\r\n /g, '')
    expect(body).toMatch(/SUMMARY:.* out\r/)
    expect(body).not.toMatch(/vacation|sick|bereavement|medical|parental|pregnan|harassment|COBRA|\$\d/i)
    expect(body).not.toMatch(/ATTENDEE|ORGANIZER|DESCRIPTION|@(?!first-twenty)/)
  })

  it('shows a change at the next read, and moves on with the day', async () => {
    const path = await make()
    const holiday = { id: 'h-test', date: SAMPLE_ANCHOR.replace(/-\d\d$/, '-28'), name: 'Zebra Day' }
    expect((await read(path)).body).not.toContain('Zebra Day')
    const res = await app.inject({ method: 'POST', url: '/api/changes', headers, payload: { changes: [{ collection: 'holidays', id: holiday.id, op: 'upsert', data: holiday, baseVersion: null }] } })
    expect(res.json().applied).toHaveLength(1)
    expect((await read(path)).body).toContain('SUMMARY:Zebra Day')
    day = '2027-06-01'
    expect((await read(path)).body).not.toContain('Zebra Day')
  })

  it('stops when it is replaced, turned off, or the password is set again', async () => {
    const first = await make()
    const second = await make()
    expect((await read(first)).statusCode).toBe(404)
    expect((await read(second)).statusCode).toBe(200)
    expect((await app.inject({ method: 'DELETE', url: '/api/calendar-link', headers })).statusCode).toBe(204)
    expect((await read(second)).statusCode).toBe(404)
    expect((await app.inject({ method: 'DELETE', url: '/api/calendar-link', headers })).statusCode).toBe(204)
    const third = await make()
    await upsertAdmin(db, ADMIN.email, ADMIN.password, WORKSPACE_ID, TEST_SCRYPT_N)
    expect((await read(third)).statusCode).toBe(404)
  })

  it('stops after a restore, which could bring back one that was turned off', async () => {
    const path = await make()
    await afterRestore(db)
    expect((await read(path)).statusCode).toBe(404)
  })

  it('needs a signed-in admin to make, and the right header', async () => {
    for (const method of ['GET', 'POST', 'DELETE'] as const) expect((await app.inject({ method, url: '/api/calendar-link', headers: CSRF })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/api/calendar-link', headers: { cookie: headers.cookie } })).statusCode).toBe(403)
    const path = await make()
    await db.query(`UPDATE users SET role = 'employee'`)
    for (const method of ['GET', 'POST', 'DELETE'] as const) expect((await app.inject({ method, url: '/api/calendar-link', headers })).statusCode).toBe(403)
    // A login that is no longer an admin: its link stops too.
    expect((await read(path)).statusCode).toBe(404)
  })

  it('reads only its own company, and goes with its login', async () => {
    const other = await signUp(app, 'kim@other.test', 'Other Co')
    const path = await make({ ...CSRF, cookie: other.cookie })
    // Nothing uploaded yet: there is no calendar to read.
    expect((await read(path)).statusCode).toBe(404)
    const mine = buildSampleDB()
    const up = await app.inject({ method: 'PUT', url: '/api/workspace', headers: { ...CSRF, cookie: other.cookie }, payload: { db: { ...mine, company: { ...mine.company, name: 'Other Co' } } } })
    expect(up.statusCode).toBe(200)
    expect((await read(path)).body).toContain('X-WR-CALNAME:Other Co calendar')
    expect((await read(await make())).body).not.toContain('Other Co')
    await db.query(`DELETE FROM users WHERE email = 'kim@other.test'`)
    expect((await read(path)).statusCode).toBe(404)
  })

  it('answers a wrong, cut off or made-up address the same way, and slows one address down', async () => {
    const path = await make()
    for (const bad of [path.slice(0, -4), path.replace('.ics', 'x.ics'), `/api/calendar/${'A'.repeat(43)}.ics`, '/api/calendar/.ics']) {
      const res = await read(bad)
      expect(res.statusCode, bad).toBe(404)
      expect(res.json()).toEqual({ error: 'not_found' })
    }
    const limited = await makeApp(db, {}, { calendarLimiter: new AddressRateLimiter({ windowMs: 60_000, perAddress: 2, global: Number.POSITIVE_INFINITY, maxKeys: 100 }) })
    const from = (remoteAddress: string) => limited.inject({ method: 'GET', url: path, remoteAddress })
    expect((await from('10.0.0.1')).statusCode).toBe(200)
    expect((await from('10.0.0.1')).statusCode).toBe(200)
    const third = await from('10.0.0.1')
    expect(third.statusCode).toBe(429)
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0)
    expect((await from('10.0.0.2')).statusCode).toBe(200)
    await limited.close()
  })
})
