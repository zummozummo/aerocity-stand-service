import { Hono } from 'hono';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { db, type DB, type Tx } from '../db/client';
import {
  aircrafts,
  flights,
  stands,
  type Flight,
  type NewFlight,
  type StandUnavailability,
} from '../db/schema';
import { parseIsoToUtc, formatUtcAsIso } from '../lib/time';
import {
  findAllocationConflicts,
  hasConflicts,
  lockFlight,
  lockStandGroup,
  type AllocationConflicts,
  type AllocationQuery,
} from '../lib/conflicts';
import { log } from '../lib/log';
import type { AppEnv } from '../app';

export const flightsRoutes = new Hono<AppEnv>();

// A timestamp must parse. We do not check for an offset: the AODB feed sends none.
const Timestamp = z.string().refine((s) => !Number.isNaN(parseIsoToUtc(s).getTime()), {
  message: 'invalid timestamp',
});

const endsAfterStart = (w: { blockStart: string; blockEnd: string }) =>
  parseIsoToUtc(w.blockEnd) > parseIsoToUtc(w.blockStart);
const endsAfterStartMessage = { message: 'blockEnd must be after blockStart', path: ['blockEnd'] };

const CreateFlightBody = z
  .object({
    flightNumber: z.string().min(1),
    flightType: z.enum(['arrival', 'departure', 'towing']),
    aircraftId: z.string(),
    standId: z.string(),
    blockStart: Timestamp,
    blockEnd: Timestamp,
  })
  .refine(endsAfterStart, endsAfterStartMessage);

const UpdateFlightBody = z.object({
  standId: z.string().optional(),
  blockStart: Timestamp.optional(),
  blockEnd: Timestamp.optional(),
});

const CheckAllocationBody = z
  .object({
    standId: z.string(),
    blockStart: Timestamp,
    blockEnd: Timestamp,
    excludeFlightId: z.string().optional(),
  })
  .refine(endsAfterStart, endsAfterStartMessage);

function serializeFlight(f: Flight) {
  return {
    id: f.id,
    flightNumber: f.flightNumber,
    flightType: f.flightType,
    aircraftId: f.aircraftId,
    standId: f.standId,
    blockStart: formatUtcAsIso(f.blockStart),
    blockEnd: formatUtcAsIso(f.blockEnd),
  };
}

function serializeUnavailability(u: StandUnavailability) {
  return {
    id: u.id,
    standId: u.standId,
    startAt: formatUtcAsIso(u.startAt),
    endAt: formatUtcAsIso(u.endAt),
    reason: u.reason,
  };
}

function serializeConflicts(c: AllocationConflicts) {
  return {
    flightConflicts: c.flightConflicts.map(serializeFlight),
    unavailabilities: c.unavailabilities.map(serializeUnavailability),
  };
}

async function checkAndLog(
  requestId: string,
  q: AllocationQuery,
  executor: DB | Tx = db,
): Promise<AllocationConflicts> {
  const conflicts = await findAllocationConflicts(executor, q);
  log(
    requestId,
    `conflict-check stand=${q.standId} window=${formatUtcAsIso(q.blockStart)}/${formatUtcAsIso(q.blockEnd)} ` +
      `found=${conflicts.flightConflicts.length + conflicts.unavailabilities.length}`,
  );
  return conflicts;
}

async function findActiveFlight(executor: DB | Tx, id: string): Promise<Flight | undefined> {
  const [row] = await executor
    .select()
    .from(flights)
    .where(and(eq(flights.id, id), isNull(flights.deletedAt)));
  return row;
}

async function standExists(executor: DB | Tx, id: string): Promise<boolean> {
  const [row] = await executor.select({ id: stands.id }).from(stands).where(eq(stands.id, id));
  return row !== undefined;
}

async function aircraftExists(executor: DB | Tx, id: string): Promise<boolean> {
  const [row] = await executor
    .select({ id: aircrafts.id })
    .from(aircrafts)
    .where(eq(aircrafts.id, id));
  return row !== undefined;
}

flightsRoutes.get('/', async (c) => {
  const rows = await db.select().from(flights).where(isNull(flights.deletedAt));
  return c.json({ flights: rows.map(serializeFlight) });
});

flightsRoutes.post('/', async (c) => {
  const parsed = CreateFlightBody.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const body = parsed.data;
  const requestId = c.get('requestId');
  log(requestId, `body=${JSON.stringify(body)}`);

  if (!(await aircraftExists(db, body.aircraftId))) {
    return c.json({ error: 'unknown_aircraft' }, 400);
  }
  if (!(await standExists(db, body.standId))) return c.json({ error: 'unknown_stand' }, 400);

  const blockStart = parseIsoToUtc(body.blockStart);
  const blockEnd = parseIsoToUtc(body.blockEnd);

  const result = await db.transaction(async (tx) => {
    await lockStandGroup(tx, body.standId);
    const conflicts = await checkAndLog(
      requestId,
      { standId: body.standId, blockStart, blockEnd },
      tx,
    );
    if (hasConflicts(conflicts)) return { conflicts };

    const row: NewFlight = {
      id: `f-${randomUUID().slice(0, 8)}`,
      flightNumber: body.flightNumber,
      flightType: body.flightType,
      aircraftId: body.aircraftId,
      standId: body.standId,
      blockStart,
      blockEnd,
    };
    const [created] = await tx.insert(flights).values(row).returning();
    return { created: created! };
  });

  if (result.conflicts) {
    return c.json({ error: 'stand_conflict', ...serializeConflicts(result.conflicts) }, 409);
  }
  log(requestId, `insert flight=${result.created.id} stand=${result.created.standId}`);
  return c.json(serializeFlight(result.created), 201);
});

// Dry run: would this allocation be accepted? Used by the controllers' UI on
// every drag of a flight bar, before they commit with POST or PATCH. It takes
// the same stand lock as a write, so its answer agrees with a write made at the
// same moment.
flightsRoutes.post('/check-allocation', async (c) => {
  const parsed = CheckAllocationBody.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const body = parsed.data;

  if (!(await standExists(db, body.standId))) return c.json({ error: 'unknown_stand' }, 400);

  const conflicts = await db.transaction(async (tx) => {
    await lockStandGroup(tx, body.standId);
    return checkAndLog(
      c.get('requestId'),
      {
        standId: body.standId,
        blockStart: parseIsoToUtc(body.blockStart),
        blockEnd: parseIsoToUtc(body.blockEnd),
        excludeFlightId: body.excludeFlightId,
      },
      tx,
    );
  });
  return c.json(serializeConflicts(conflicts));
});

// Re-time a flight and/or move it to another stand.
flightsRoutes.patch('/:id', async (c) => {
  const parsed = UpdateFlightBody.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const body = parsed.data;
  const requestId = c.get('requestId');
  log(requestId, `body=${JSON.stringify(body)}`);
  const id = c.req.param('id');

  const result = await db.transaction(async (tx) => {
    await lockFlight(tx, id);
    const flight = await findActiveFlight(tx, id);
    if (!flight) return { notFound: true as const };

    // Check the stand the flight is moving to, which may not be its current one.
    const standId = body.standId ?? flight.standId;
    const blockStart = body.blockStart ? parseIsoToUtc(body.blockStart) : flight.blockStart;
    const blockEnd = body.blockEnd ? parseIsoToUtc(body.blockEnd) : flight.blockEnd;

    if (blockEnd <= blockStart) return { badWindow: true as const };
    if (!(await standExists(tx, standId))) return { unknownStand: true as const };

    await lockStandGroup(tx, standId);
    // The flight must not be reported as conflicting with itself.
    const conflicts = await checkAndLog(
      requestId,
      { standId, blockStart, blockEnd, excludeFlightId: flight.id },
      tx,
    );
    if (hasConflicts(conflicts)) return { conflicts };

    const [updated] = await tx
      .update(flights)
      .set({ standId, blockStart, blockEnd, updatedAt: new Date() })
      .where(eq(flights.id, flight.id))
      .returning();
    return { updated: updated! };
  });

  if (result.notFound) return c.json({ error: 'flight_not_found' }, 404);
  if (result.badWindow) return c.json({ error: 'blockEnd must be after blockStart' }, 400);
  if (result.unknownStand) return c.json({ error: 'unknown_stand' }, 400);
  if (result.conflicts) {
    return c.json({ error: 'stand_conflict', ...serializeConflicts(result.conflicts) }, 409);
  }
  log(requestId, `update flight=${result.updated.id} stand=${result.updated.standId}`);
  return c.json(serializeFlight(result.updated));
});

// Cancel a flight. Cancelled flights are kept (soft delete) so they can be
// restored if the airline reinstates the rotation.
flightsRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const cancelledId = await db.transaction(async (tx) => {
    await lockFlight(tx, id);
    const flight = await findActiveFlight(tx, id);
    if (!flight) return null;
    const now = new Date();
    await tx
      .update(flights)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(flights.id, flight.id));
    return flight.id;
  });
  if (!cancelledId) return c.json({ error: 'flight_not_found' }, 404);
  log(c.get('requestId'), `cancel flight=${cancelledId}`);
  return c.body(null, 204);
});

// Un-cancel a flight.
flightsRoutes.post('/:id/restore', async (c) => {
  const id = c.req.param('id');
  const requestId = c.get('requestId');

  const result = await db.transaction(async (tx) => {
    await lockFlight(tx, id);
    const [flight] = await tx.select().from(flights).where(eq(flights.id, id));
    if (!flight) return { notFound: true as const };
    if (flight.deletedAt === null) return { restored: flight };

    // A cancelled flight's stand may have been taken since it was cancelled.
    await lockStandGroup(tx, flight.standId);
    const conflicts = await checkAndLog(
      requestId,
      {
        standId: flight.standId,
        blockStart: flight.blockStart,
        blockEnd: flight.blockEnd,
        excludeFlightId: flight.id,
      },
      tx,
    );
    if (hasConflicts(conflicts)) return { conflicts };

    const [restored] = await tx
      .update(flights)
      .set({ deletedAt: null, updatedAt: new Date() })
      .where(eq(flights.id, id))
      .returning();
    return { restored: restored! };
  });

  if (result.notFound) return c.json({ error: 'flight_not_found' }, 404);
  if (result.conflicts) {
    return c.json({ error: 'stand_conflict', ...serializeConflicts(result.conflicts) }, 409);
  }
  log(requestId, `restore flight=${result.restored.id}`);
  return c.json(serializeFlight(result.restored));
});
