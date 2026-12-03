import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { DB, Tx } from '../db/client';
import {
  flights,
  stands,
  standUnavailability,
  type Flight,
  type StandUnavailability,
} from '../db/schema';

export interface AllocationQuery {
  standId: string;
  blockStart: Date;
  blockEnd: Date;
  /** Ignore this flight when looking for conflicts (used when re-timing it). */
  excludeFlightId?: string;
}

export interface AllocationConflicts {
  flightConflicts: Flight[];
  unavailabilities: StandUnavailability[];
}

/**
 * The stands that share tarmac with `standId`, including itself.
 *   parent  -> itself + its sub-stands
 *   sub     -> itself + its parent   (the sibling sub-stand is independent)
 *   regular -> itself
 */
async function relatedStandIds(db: DB | Tx, standId: string): Promise<string[]> {
  const [stand] = await db.select().from(stands).where(eq(stands.id, standId));
  if (!stand) return [standId];
  if (stand.parentStandId) return [stand.id, stand.parentStandId];
  const children = await db.select().from(stands).where(eq(stands.parentStandId, stand.id));
  return [stand.id, ...children.map((c) => c.id)];
}

// Half-open intervals: [aStart, aEnd) and [bStart, bEnd) overlap iff each
// starts before the other ends.
function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Takes a transaction-scoped lock on the tarmac group of `standId`, so that
 * two writes to the same tarmac cannot both check and then both insert. The
 * key is the parent stand (or the stand itself), so a parent, its sub-stands
 * and any write touching them all queue on one lock. Released at commit.
 * Must be called inside a transaction, before the conflict check.
 */
export async function lockStandGroup(tx: DB | Tx, standId: string): Promise<void> {
  const [stand] = await tx.select().from(stands).where(eq(stands.id, standId));
  const key = stand?.parentStandId ?? standId;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
}

/**
 * Serialises writes to one flight, so a move, cancel or restore always reads
 * the flight's latest state. Take this before the stand lock. Every write
 * path takes at most one flight lock and then one stand-group lock, in that
 * order, so the two kinds of lock cannot deadlock.
 */
export async function lockFlight(tx: DB | Tx, flightId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'flight:' + flightId}))`);
}

/**
 * Everything that prevents `q.standId` from being used for the given window.
 * This is the single place the conflict rules live — every write path should
 * go through it.
 */
export async function findAllocationConflicts(
  db: DB | Tx,
  q: AllocationQuery,
): Promise<AllocationConflicts> {
  const standIds = await relatedStandIds(db, q.standId);

  // Fetch the stand group's flights and filter here. The SQL version of the
  // overlap predicate was hard to review, and the table is small.
  const activeFlights = await db
    .select()
    .from(flights)
    .where(and(inArray(flights.standId, standIds), isNull(flights.deletedAt)));

  const flightConflicts = activeFlights.filter(
    (f) =>
      f.id !== q.excludeFlightId && overlaps(f.blockStart, f.blockEnd, q.blockStart, q.blockEnd),
  );

  const closures = await db
    .select()
    .from(standUnavailability)
    .where(inArray(standUnavailability.standId, standIds));

  const unavailabilities = closures.filter((u) =>
    overlaps(u.startAt, u.endAt, q.blockStart, q.blockEnd),
  );

  return { flightConflicts, unavailabilities };
}

export function hasConflicts(c: AllocationConflicts): boolean {
  return c.flightConflicts.length > 0 || c.unavailabilities.length > 0;
}
