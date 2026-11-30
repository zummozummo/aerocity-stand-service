# Aerocity International Airport: Stand Allocation Service, week one

> A take-home exercise for a full-stack role: mostly backend, with one small
> piece of React. Plan for **4 to 6 hours** and **stop at 6**: whatever is
> left goes under "Not done" in `DECISIONS.md`. Your deadline is
> the date in the email that brought you here. Submit a git repository
> (private link or zipped, `node_modules/` excluded) **with your real commit
> history, not squashed**. We grade your code, your tests, your
> `DECISIONS.md`, and a 45-minute follow-up call in which you change your own
> code live.

## The setting

You've joined **AeroOps Ground Services**, which runs ground operations at the
(fictional) **Aerocity International Airport**. The stand allocation service
went live three weeks ago. Tomas, who built it, has moved to another team and
is not reachable this week. It is yours now.

**The test suite is green. Production is not.** Controllers have reported
double-booked stands, and two tickets are waiting for you:

| Ticket | What it is |
|---|---|
| [`tickets/INC-204.md`](./tickets/INC-204.md) | Incident: double-booked stands in production |
| [`tickets/UI-58.md`](./tickets/UI-58.md) | Defect: the board shows a move that was refused |

You also have a snapshot of the production database
(`data/production-snapshot.sql`), an application log excerpt
(`incident/app.log`), and the controllers' board in [`web/`](./web), a small
React app that Tomas also built.

New to airport software? Read [`GLOSSARY.md`](./GLOSSARY.md) first. It takes
five minutes. You are not graded on aviation knowledge.

## What you can trust

This is an inherited codebase. Tickets, code comments, existing tests, docs
and data were written by busy people and **any of them can be out of date,
incomplete, or wrong**. They can also disagree with each other.

Three sections of this README are the exception. **Domain rules**, **API
contract** and **Board contract** are correct and final. When anything else
disagrees with them, they win.

The people in the tickets cannot be reached before your deadline. Where you
need an answer you can't get, decide, and write down what you assumed and what
you would ask. Not every suggestion in the tickets should be followed, and you
may not get to everything in the time. Choosing what not to do, and saying so,
is part of the exercise. Something left undone and listed beats something done
and wrong.

## Setup

```bash
docker compose up -d      # Postgres on :55433
cp .env.example .env
bun install
bun run db:reset          # empty database, all migrations applied
bun run test              # green
bun run db:seed           # optional: load the production snapshot
bun run dev               # server on :8080
```

The board has its own `package.json`:

```bash
cd web
bun install
bun run test              # green
bun run dev               # board on :5173, needs the server on :8080
```

You need **Bun ≥ 1.0** and **Docker**. If you can't run Docker, any Postgres
16 reachable at the `DATABASE_URL` in `.env` works just as well.

If the setup itself fails on your machine, reply to the email that brought
you here. That is the one question we answer before the deadline.

Schema changes go in `migrations/` as new numbered `.sql` files. Production
already has `0001_init.sql` applied and already contains the snapshot data, so
any migration you add will run against that data. Reproduce a deployment
locally with:

```bash
bun run db:prod-sim       # 0001 → load snapshot → your migrations
```

## Domain rules

1. A flight occupies its stand for the half-open interval
   `[blockStart, blockEnd)`. A flight ending at `T` and another starting at `T`
   do not overlap.
2. **MARS stands.** A parent stand and each of its sub-stands share tarmac and
   are mutually exclusive at any moment. The two sub-stands of one parent are
   independent of each other.
3. **Towing flights** occupy their stand like any other flight.
4. **Cancelled flights** (`deleted_at IS NOT NULL`) occupy nothing.
5. **Stand unavailability** rows are planned closures. A stand cannot be
   allocated during `[start_at, end_at)`, and the MARS rule applies to closures
   as it does to flights.
6. **No write may leave two active flights occupying the same tarmac at the
   same time.** This holds for every way a flight can come to occupy a stand,
   and it holds when requests arrive at the same instant on different
   instances of the service. Production runs two instances.
7. **Time.** The airport operates in `Asia/Singapore` (UTC+8, no daylight
   saving). The database stores UTC. What a timestamp means must never depend
   on the timezone of the machine the service happens to run on.

## API contract

| Method and path | Success | Failures |
|---|---|---|
| `GET /flights` | `200 { flights: Flight[] }`, active flights only | |
| `POST /flights` | `201 Flight` | `4xx` invalid input · `409` conflict |
| `PATCH /flights/:id` | `200 Flight` | `4xx` invalid input · `404` · `409` conflict |
| `DELETE /flights/:id` | `204`, the flight is cancelled | `404` |
| `POST /flights/:id/restore` | `200 Flight` | `404` · `409` conflict |
| `POST /flights/check-allocation` | `200 { flightConflicts, unavailabilities }` | `4xx` invalid input |
| `GET /stands` | `200 { stands: Stand[] }` | |

- `POST /flights` takes `{ flightNumber, flightType, aircraftId, standId,
  blockStart, blockEnd }`. `PATCH` takes any subset of `{ standId, blockStart,
  blockEnd }`. `check-allocation` takes `{ standId, blockStart, blockEnd,
  excludeFlightId? }`.
- A conflict is `409 { error: "stand_conflict", flightConflicts: Flight[],
  unavailabilities: StandUnavailability[] }`. A request that loses a race is a
  conflict like any other and gets a `409`.
- `check-allocation` is a dry run of the same rules the write endpoints
  enforce. Controllers act on its answer within seconds. If it says a stand is
  free, a write for the same allocation should succeed, and the other way
  round.
- A client mistake is always a `4xx`, never a `5xx`.
- Timestamps in responses are ISO-8601 with an explicit offset.
- You may add optional request fields and extra response fields. Do not
  rename or remove routes, fields, tables or columns. Columns you add need a
  default.

## Board contract

The board in `web/` is what controllers look at all day. It shows every active
flight on its stand and lets a controller move a flight to another stand.

- `web/src/App.tsx` exports `App`, which takes no props. It reads
  `GET /api/stands` and `GET /api/flights` and moves a flight with
  `PATCH /api/flights/:id` and `{ standId }`, all through `fetch`. In
  development, `/api` is proxied to the service.
- Each stand is a region named `Stand <id>`, for example `Stand B2`. Each
  flight is an article named by its flight number, inside the region of the
  stand it is on.
- A flight can be moved in two ways. Each flight has a menu (a `select`)
  named `Move <flight number> to`, with one option per stand. A flight can
  also be dragged with native HTML drag and drop, carrying its id as
  `text/plain`, and dropped on a stand's region.

1. **The board does not lie.** Once the service has answered, the board shows
   what the service holds. A move that is refused, or that fails, leaves the
   flight on the stand it came from.
2. **A refused move says why.** When the service answers `409`, the board
   shows an element with `role="alert"` that names every flight in
   `flightConflicts` by its flight number and gives the `reason` of every
   closure in `unavailabilities`.
3. **Any other failure is also shown.** A move that fails for another reason
   (the network, a `5xx`) raises an alert too. It never looks like a move that
   worked.
4. **Time.** The board shows airport local time (`Asia/Singapore`) in the form
   `21 Nov 10:00-11:30`, whatever the timezone of the machine the browser
   runs on.
5. These rules hold for every way of moving a flight on the board.

You may restyle and restructure the board. Keep the names above, `fetch`, and
native drag and drop: our checks drive the board through them.

## What to hand in

1. **Code and tests.** Fix what is broken, build what should be built.
2. **`DECISIONS.md`**, filled in. It has a hard limit of **800 words**. We
   stop reading at the limit.
3. **Your commit history.**

## How we grade

We run your tests, and then we run our own suite, which you don't have. It
exercises the domain rules and the API contract over HTTP, on an empty
database with all migrations applied, with the process timezone set to several
different values, and with concurrent requests. We also run `db:prod-sim` on
your branch and compare the flight data before and after.

For the board we run our own checks against `web/`. They render `App`, answer
its `fetch` calls themselves, and move flights with the Move menu and with
drag and drop, on machines set to several timezones.

Then we read, in this order:

1. Are the domain rules true for every endpoint, and the board contract for
   every way of moving a flight, not only the ones the tickets mention?
2. What did you decide where the material was ambiguous, wrong, or in
   conflict, and is the reasoning sound?
3. Do your tests pin the behaviour your changes depend on?
4. Is `DECISIONS.md` accurate against your code? A claim we can't find in the
   code counts against you.
5. Restraint. Small, clear and correct beats large. We don't reward volume, in
   code, tests or prose.

Not graded: visual design, auth, deployment, CI, aviation knowledge. The board
is judged on what it tells the controller, not on how it looks.

## AI tools

Use whatever you like. Everyone does. That is why this exercise is built the
way it is: an assistant will produce a plausible answer to every ticket, and
several of those answers are wrong. We grade the decisions, and in the
follow-up call you will explain and modify your code without preparation. A
line you can't defend costs more than a line you didn't write.

## Your work stays yours

We use your submission only to assess your application. Nothing from it goes
into a product. Please keep the exercise and your solution private: no public
repositories, gists or posts.
