# Domain glossary

> The airport vocabulary your teammates use. Five minutes. Knowing it helps you
> read the code and the tickets; you are not graded on it.

## Stand

A parking position for one aircraft on the tarmac, with an ID like `A1` or
`B2`. Not a runway, and not a gate (the gate is the door inside the terminal).
Table: `stands`.

## Narrow-body, wide-body

Size classes. A narrow-body is an A320 or a 737; a wide-body is a 777 or an
A350. `aircrafts.wake_category` and `stands.max_wake_category` record them.
This service does not check that an aircraft fits its stand, and you are not
asked to add that.

## MARS stand

One large stand that can be used either as a single wide-body position or as
two narrow-body positions side by side.

```
 One wide-body on the parent           Two narrow-bodies on the sub-stands
┌───────────────────────────────┐     ┌───────────────────────────────┐
│              A1               │     │              A1               │
│   ┌───────────────────────┐   │     │  ┌───────────┐ ┌───────────┐  │
│   │      ✈ wide-body      │   │     │  │    A1L    │ │    A1R    │  │
│   └───────────────────────┘   │     │  │  ✈ narrow │ │  ✈ narrow │  │
└───────────────────────────────┘     │  └───────────┘ └───────────┘  │
                                      └───────────────────────────────┘
```

`stands.parent_stand_id` is `NULL` for a regular stand or a MARS parent, and
holds the parent's ID for a sub-stand. Aerocity has one MARS group: `A1` with
`A1L` and `A1R`.

## Block time

The period an aircraft physically occupies a stand, from **block-in** (chocks
on) to **block-out** (chocks off). `flights.block_start` and
`flights.block_end`.

## Flight types, and what a "flight" is here

A row in `flights` is one **movement** that occupies a stand, not one journey.

- `arrival`: the aircraft has landed and is on the stand while passengers and
  bags come off.
- `departure`: the aircraft is on the stand being prepared and boarded, until
  it pushes back.
- `towing`: the aircraft is moved between stands by a tug, without
  passengers, and then sits on the destination stand.

## Turnaround

Most aircraft arrive, are turned around, and leave again from the same stand
without moving. In the data that is two rows for the same aircraft on the same
stand, back to back: an `arrival` whose `block_end` equals the `block_start` of
a `departure`. The aircraft never leaves the stand in between. AC100 and AC101
in the snapshot are one turnaround of aircraft `9V-AAA`.

## Stand unavailability

A planned closure of a stand: repainting, jet-bridge maintenance, a spill.
Table: `stand_unavailability`. The airport's maintenance system owns this table
and writes to it directly. This service only reads it.

## Ops controllers

The people who allocate stands. They drag flights around a timeline board
(the *ops UI*). Each drag step calls `check-allocation`; dropping the flight
calls `POST` or `PATCH`. Several controllers work the same apron at once.

## AODB feed

An *Airport Operational Database* is an airline's or airport's master schedule
system. Meridian Air's AODB pushes its planned flights into this service every
night by calling `POST /flights`, as client `aodb-feed`. Nobody at Aerocity
controls what that system sends.

## Cancel and restore

Cancelling a flight sets `deleted_at` (a soft delete). Airlines reinstate
cancelled rotations often enough that controllers can restore one.

## Asia/Singapore

The airport's timezone: UTC+8 all year, no daylight saving. Controllers,
tickets and airlines speak local time. The database stores UTC in
`timestamp without time zone` columns.
