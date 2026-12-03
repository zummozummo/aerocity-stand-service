# Decisions

> Hard limit: **800 words** across the whole file, not counting these
> instructions, headings or table syntax. We stop reading at the limit. Short,
> specific and true beats thorough. Point to code by `file:line` or function
> name instead of describing it.

## 1. INC-204: what actually happened

One row per reported double-booking. For each: the cause, how you know (which
row, which log line), and what you changed. If something reported is not a
defect, say so.

| # | Reported | Cause | Evidence | Change |
|---|---|---|---|---|
| 1 | B2: AC210 / AC377 | Race: create checked, then inserted, with no lock. | `app.log` 06:41:07: `a41c` and `9d02` both `found=0`. | Writes run under `lockStandGroup` in a transaction (`src/lib/conflicts.ts`). |
| 2 | B3: AC455 / AC120 | Move checked the old stand, not the target. | Log 09:12:44 `c7e0`: move to B3, `conflict-check stand=B4`. | `PATCH` checks the target stand (`src/routes/flights.ts`). |
| 3 | C1: AC600 / AC610 | Restore had no conflict check. | Log 01:05:20 `c15b`: restore, no `conflict-check` line. | Restore checks under lock, returns 409. |
| 4 | A1: AC301 / AC302 | Not a conflict defect: sibling sub-stands A1L and A1R (rule 2). | Snapshot: `f-ac301` on A1L, `f-ac302` on A1R. | None. |
| 5 | B3 14:00: AC130 / MR702 | AODB times have no offset, so they were read as UTC, not airport local (`src/lib/time.ts`). | Snapshot `f-ac702` is 14:00 UTC; ticket: "All times local". | Fixed: no-offset times are airport local. Stored rows unchanged (section 7). |

Anything else wrong in production that the ticket does not mention:

Rows 1 to 3 are the only same-stand overlaps in the snapshot. Also fixed:
browser-timezone times, 500s on bad timestamps, accepted end-before-start, and
dry-run/write disagreement. Open: wake category is never checked.

## 2. Existing data

What did you do about rows already in production that break the rules, and
why? What happens to them when your branch is deployed? What does ops need to
do, and for which flights?

No production rows changed. Three overlapping pairs remain. New guards stop only
new overlaps, so re-timing or restoring AC210, AC377, AC120, AC455, AC600 or
AC610 returns 409 until one flight of each pair moves. Ops decide which. Ravi's
index on `(stand_id, block_start)` would miss these pairs (starts 15 to 30
minutes apart), so I did not add it.

## 3. UI-58: the board

What a controller now sees when a move is refused, and when it fails for
another reason, for each way of moving a flight. What you did about times.

- **Saved:** the card moves, then takes the service's flight.
- **Refused (409):** the card returns; a `role="alert"` names each flight in `flightConflicts` and each closure's reason.
- **Failed (network, 5xx, bad reply):** the card returns, with an alert.
- Move menu and drag share `move()` (`web/src/App.tsx`).
- **Times:** `formatBlock` uses `timeZone: 'Asia/Singapore'` (`web/src/time.ts`). Tests pass in three timezones.

I did not add Tomas's browser overlap check (it duplicates the rules).

## 4. Things I did not do as asked

Tickets, comments, suggestions, docs or tests that you declined, changed, or
overrode, and why. Include existing tests you edited or deleted.

- **Edited two tests:** `keeps the card where the controller put it` contradicted board rule 1 (you chose this). `accepts timestamps without an offset` assumed UTC, which depends on the machine (rule 7); it now expects airport local time.
- **Added a `timeZone` option,** which `AGENTS.md` forbids; README domain rule 7 and board rule 4 require Singapore.
- **No offset validation:** zoned times are taken as written.
- **Declined:** Ravi's migration `0002`, Daniel's `window.location.reload()`, and the `<` vs `<=` theory.

## 5. Questions

Up to five questions you would ask before this ships, each with who you would
ask and the assumption you built on in the meantime.

1. Does the AODB feed send Singapore wall-clock times with no offset? Ask Daniel and Meridian's AODB team before deploy. Assumed yes, implemented; MR702 is 06:00 UTC.
2. Are closure times in `stand_unavailability` UTC or Singapore time? Ask Ravi. Assumed UTC, unverified.
3. Should wake category be checked against the stand? Ask Farah. Assumed no.
4. Which flight yields in each overlapping pair? Ask Farah. Assumed none changed yet.
5. Should overlaps also be guarded in the database? Ask Ravi. Assumed the application lock suffices.

## 6. What my tools got wrong

If you used an AI assistant: two or three specific things it proposed or wrote
that you rejected or corrected, and how you noticed. If you did not use one,
say so.

- My first race test passed on unchanged code, so it proved nothing.
- I treated the board's flights as production data. They were test fixtures.
- I rewrote `src/routes/flights.ts` in one go.

## 7. Not done

What you left out or would not ship as it stands, in priority order.

1. Stored AODB rows are still 8 hours off. Ops and Ravi decide any correction; Meridian confirms the feed's timezone first.
2. Overlapping production rows. Ops decision per pair.
3. Wake category check. Needs a decision.
4. Database overlap guard. Ravi.
5. Red stand highlight after a cancelled drag. Likely a late dry-run response.
6. The stand lock also queues M1L and M1R writes.
7. Concurrency is tested in one process only.
