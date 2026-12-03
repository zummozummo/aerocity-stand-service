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
 * Takes transaction-scoped locks so that two writes to the same tarmac cannot
 * both check and then both insert. Released at commit. Must be called inside a
 * transaction, before the conflict check.
 *
 * - A parent or standalone stand takes its own key exclusively. The parent's
 *   key is also what its sub-stands share, so an exclusive lock on the parent
 *   waits for every sub-stand write, and every sub-stand write waits for it.
 * - A sub-stand takes its parent's key shared, then its own key exclusively.
 *   Sibling sub-stands hold the parent shared at the same time, so they do not
 *   queue behind each other. Two writes to the same sub-stand still do.
 *
 * Lock order is always parent key, then own key, so these cannot deadlock.
 */
export async function lockStandGroup(tx: DB | Tx, standId: string): Promise<void> {
  const [stand] = await tx.select().from(stands).where(eq(stands.id, standId));
  if (stand?.parentStandId) {
    await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext(${stand.parentStandId}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${stand.id}))`);
    return;
  }
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${standId}))`);
}

/**
 * Serialises writes to one flight, so a move, cancel or restore always reads
 * the flight's latest state. Take this before the stand lock. Every write
 * path takes its flight lock before any stand-group lock, so the two kinds of
 * lock cannot deadlock.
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
