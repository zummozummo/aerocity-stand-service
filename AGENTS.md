# AGENTS.md

Notes for AI coding assistants working in this repo (humans welcome too).
— Tomas, last updated 2026-11-03

## Project

Stand allocation service for Aerocity International Airport. Bun, Hono,
Drizzle ORM, Postgres 16, Vitest.

- `src/routes/` — HTTP handlers
- `src/lib/conflicts.ts` — the conflict rules; all of them live here
- `src/lib/time.ts` — timestamp parsing and formatting
- `migrations/` — SQL migrations, applied in order by `src/db/migrate.ts`

## Commands

- `bun run test` — run the suite (needs `docker compose up -d` first)
- `bun run type-check`, `bun run lint`
- `bun run db:reset` — empty database with all migrations

## Rules

- **Tests are the contract with ops.** Never edit or delete an existing test.
  If a test fails after your change, your change is wrong. Add new tests in
  new `it(...)` blocks.
- **Timestamps.** All clients send UTC, so `new Date(input)` in `time.ts` is
  correct as it is. Do not add a date library and do not add offset
  validation: the AODB feed sends timestamps without a suffix and it must keep
  working.
- **Keep the overlap filter in JS** (`overlaps()` in `conflicts.ts`). We tried
  the SQL version and it was hard to review. The flights table is small.
- **MARS** is handled inside `findAllocationConflicts`. Every write path
  already goes through it; you don't need to think about stand groups
  elsewhere.
- **Schema changes go through Ravi (DBA).** Prefer a fix in application code
  over a migration. If Ravi has already proposed a migration, use his.
- Keep diffs small. Don't refactor what you weren't asked to touch.
- Match the existing code style; run prettier before committing.

## The ops board (`web/`)

Vite, React 18, Vitest with Testing Library. It has its own `package.json`:
`cd web && bun install && bun run test`.

- `web/src/App.tsx` — the board
- `web/src/api.ts` — calls to the service
- `web/src/time.ts` — how times are shown

Rules for the board:

- **The card stays where the controller dropped it.** The board updates before
  the service answers and never moves a card back. In the pilot, controllers
  found a jumping card disorienting. A test pins this.
- **Times.** `toLocaleTimeString` with no `timeZone` is right: the ops room
  machines run on Singapore time and the test script sets the same. Do not add
  a `timeZone` option or a date library.
- No new dependencies in `web/`.
