import { Hono } from 'hono';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { db } from '../db/client';
import { flights, type Flight, type NewFlight, type StandUnavailability } from '../db/schema';
import { parseIsoToUtc, formatUtcAsIso } from '../lib/time';
import {
  findAllocationConflicts,
  hasConflicts,
  type AllocationConflicts,
  type AllocationQuery,
} from '../lib/conflicts';
import { log } from '../lib/log';
import type { AppEnv } from '../app';

export const flightsRoutes = new Hono<AppEnv>();

const CreateFlightBody = z.object({
  flightNumber: z.string().min(1),
  flightType: z.enum(['arrival', 'departure', 'towing']),
  aircraftId: z.string(),
  standId: z.string(),
  blockStart: z.string(),
  blockEnd: z.string(),
});

const UpdateFlightBody = z.object({
  standId: z.string().optional(),
  blockStart: z.string().optional(),
  blockEnd: z.string().optional(),
});

const CheckAllocationBody = z.object({
  standId: z.string(),
  blockStart: z.string(),
  blockEnd: z.string(),
  excludeFlightId: z.string().optional(),
});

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

async function checkAndLog(requestId: string, q: AllocationQuery): Promise<AllocationConflicts> {
  const conflicts = await findAllocationConflicts(db, q);
  log(
    requestId,
    `conflict-check stand=${q.standId} window=${formatUtcAsIso(q.blockStart)}/${formatUtcAsIso(q.blockEnd)} ` +
      `found=${conflicts.flightConflicts.length + conflicts.unavailabilities.length}`,
  );
  return conflicts;
}

async function findActiveFlight(id: string): Promise<Flight | undefined> {
  const [row] = await db
    .select()
    .from(flights)
    .where(and(eq(flights.id, id), isNull(flights.deletedAt)));
  return row;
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

  const blockStart = parseIsoToUtc(body.blockStart);
  const blockEnd = parseIsoToUtc(body.blockEnd);

  const conflicts = await checkAndLog(requestId, { standId: body.standId, blockStart, blockEnd });
  if (hasConflicts(conflicts)) {
    return c.json({ error: 'stand_conflict', ...serializeConflicts(conflicts) }, 409);
  }

  const row: NewFlight = {
    id: `f-${randomUUID().slice(0, 8)}`,
    flightNumber: body.flightNumber,
    flightType: body.flightType,
    aircraftId: body.aircraftId,
    standId: body.standId,
    blockStart,
    blockEnd,
  };
  const [created] = await db.insert(flights).values(row).returning();
  log(requestId, `insert flight=${created!.id} stand=${created!.standId}`);
  return c.json(serializeFlight(created!), 201);
});

// Dry run: would this allocation be accepted? Used by the controllers' UI on
// every drag of a flight bar, before they commit with POST or PATCH.
flightsRoutes.post('/check-allocation', async (c) => {
  const parsed = CheckAllocationBody.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const body = parsed.data;

  const conflicts = await checkAndLog(c.get('requestId'), {
    standId: body.standId,
    blockStart: parseIsoToUtc(body.blockStart),
    blockEnd: parseIsoToUtc(body.blockEnd),
    excludeFlightId: body.excludeFlightId,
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

  const flight = await findActiveFlight(c.req.param('id'));
  if (!flight) return c.json({ error: 'flight_not_found' }, 404);

  const blockStart = body.blockStart ? parseIsoToUtc(body.blockStart) : flight.blockStart;
  const blockEnd = body.blockEnd ? parseIsoToUtc(body.blockEnd) : flight.blockEnd;

  // The flight must not be reported as conflicting with itself.
  const conflicts = await checkAndLog(requestId, {
    standId: flight.standId,
    blockStart,
    blockEnd,
    excludeFlightId: flight.id,
  });
  if (hasConflicts(conflicts)) {
    return c.json({ error: 'stand_conflict', ...serializeConflicts(conflicts) }, 409);
  }

  const [updated] = await db
    .update(flights)
    .set({ standId: body.standId ?? flight.standId, blockStart, blockEnd, updatedAt: new Date() })
    .where(eq(flights.id, flight.id))
    .returning();
  log(requestId, `update flight=${updated!.id} stand=${updated!.standId}`);
  return c.json(serializeFlight(updated!));
});

// Cancel a flight. Cancelled flights are kept (soft delete) so they can be
// restored if the airline reinstates the rotation.
flightsRoutes.delete('/:id', async (c) => {
  const flight = await findActiveFlight(c.req.param('id'));
  if (!flight) return c.json({ error: 'flight_not_found' }, 404);

  const now = new Date();
  await db.update(flights).set({ deletedAt: now, updatedAt: now }).where(eq(flights.id, flight.id));
  log(c.get('requestId'), `cancel flight=${flight.id}`);
  return c.body(null, 204);
});

// Un-cancel a flight.
flightsRoutes.post('/:id/restore', async (c) => {
  const id = c.req.param('id');
  const [restored] = await db
    .update(flights)
    .set({ deletedAt: null, updatedAt: new Date() })
    .where(eq(flights.id, id))
    .returning();
  if (!restored) return c.json({ error: 'flight_not_found' }, 404);
  log(c.get('requestId'), `restore flight=${restored.id}`);
  return c.json(serializeFlight(restored));
});
