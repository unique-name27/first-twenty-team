-- 008_calendar_links (docs/SERVER.md, "Calendar links"; server/src/calendar).
-- Never edit a migration that has been applied anywhere: add server/sql/009_*.sql instead.
--
-- A private address a login can add to Google Calendar, Outlook or Apple Calendar, which then reads the
-- company's dates from it. At most one per login: making a new one replaces the old. Only the SHA-256 of its
-- token is kept, as for sessions and invites, so the address cannot be shown again. It goes with its login
-- and its company (the foreign keys cascade).
-- Holds a credential's hash, so server/deploy/viewer-role.sql keeps the read-only login out of it.

CREATE TABLE calendar_links (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
