// A login's private calendar address (migration 008): made, replaced, turned off and looked up. The token in
// the address is the only copy; the database keeps its hash.
import { hashToken, isTokenShape, newToken } from '../auth'
import type { Queryable } from '../db'

/** When the login's link was made, or null when it has none. */
export async function calendarLinkOf(db: Queryable, userId: string): Promise<{ createdAt: string } | null> {
  const r = await db.query<{ created_at: Date | string }>('SELECT created_at FROM calendar_links WHERE user_id = $1', [userId])
  return r.rows[0] ? { createdAt: new Date(r.rows[0].created_at).toISOString() } : null
}

/** A new link for the login. The one it had stops working. */
export async function createCalendarLink(db: Queryable, userId: string): Promise<{ token: string; createdAt: string }> {
  const token = newToken()
  const r = await db.query<{ created_at: Date | string }>(
    `INSERT INTO calendar_links (user_id, token_hash) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, created_at = now() RETURNING created_at`,
    [userId, hashToken(token)],
  )
  return { token, createdAt: new Date(r.rows[0].created_at).toISOString() }
}

/** Turns the login's link off. False when it had none. */
export async function deleteCalendarLink(db: Queryable, userId: string): Promise<boolean> {
  return (await db.query('DELETE FROM calendar_links WHERE user_id = $1', [userId])).rowCount > 0
}

export type CalendarTarget = { workspaceId: string; lastSeq: number }

/**
 * The company a link's token reads, or null: malformed, unknown, replaced or turned off, a login that is no
 * longer an admin (the feed is the admin's calendar), or a company that holds no records yet.
 */
export async function calendarTarget(db: Queryable, token: unknown): Promise<CalendarTarget | null> {
  if (!isTokenShape(token)) return null
  const r = await db.query<{ id: string; last_seq: unknown }>(
    `SELECT w.id, w.last_seq FROM calendar_links l JOIN users u ON u.id = l.user_id JOIN workspaces w ON w.id = u.workspace_id
      WHERE l.token_hash = $1 AND u.role = 'admin' AND w.initialized_at IS NOT NULL`,
    [hashToken(token)],
  )
  return r.rows[0] ? { workspaceId: r.rows[0].id, lastSeq: Number(r.rows[0].last_seq) } : null
}
