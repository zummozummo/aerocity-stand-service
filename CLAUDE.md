@AGENTS.md

# Working in this repo (Claude Code)

## Precedence

- The README sections **Domain rules**, **API contract** and **Board contract** are final. Where they conflict with `AGENTS.md`, the tickets or code comments, the README wins. Example: README domain rule 7 and board rule 4 require `Asia/Singapore` times, so the board's `timeZone` option overrides the older "no timeZone" note in `AGENTS.md`.
- When a rule forces a change to an existing test, change only that test, and record the change and its reason in `DECISIONS.md`.

## Commands

- Backend tests need the database URL, because `bun run test` does not load `.env`:
  `DATABASE_URL=postgres://<user>@localhost:5432/aerocity bun run test`
  (Use the URL in your own `.env`.)
- Backend checks: `bun run type-check`, `bun run lint`.
- Board: `cd web && bun run test`, `bun run type-check`, `bun run build`. Run the board tests under more than one timezone, for example `TZ=UTC` and `TZ=America/New_York`.
- Rebuild the local database from the production snapshot: `bun run db:prod-sim`.

## Rules for changes

- Add new `it(...)` blocks; don't edit existing tests unless the precedence rule above requires it.
- Never write to production data, and never move, cancel or re-time flights in any environment except the local test database.
- Keep diffs small and reviewable. Don't reformat lines you didn't change.
- Format with Prettier using `--single-quote --print-width 100`. Don't reformat a file that wasn't already clean with those settings, unless you are changing most of it.
- No new dependencies in `web/`.
- Create, move and restore run in a transaction that holds `lockStandGroup` on the target stand, and call `findAllocationConflicts` under that lock. A sub-stand takes its parent shared and itself exclusive, so siblings run together. A parent or standalone stand takes itself exclusive. Move and restore also take `lockFlight` on the flight first. Cancel takes only `lockFlight`.
- Migrations run under a session advisory lock (`src/db/migrate.ts`), so two instances cannot migrate at once.
