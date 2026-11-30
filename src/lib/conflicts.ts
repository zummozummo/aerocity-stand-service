import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { DB } from '../db/client';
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
async function relatedStandIds(db: DB, standId: string): Promise<string[]> {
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
 * Everything that prevents `q.standId` from being used for the given window.
 * This is the single place the conflict rules live — every write path should
 * go through it.
 */
export async function findAllocationConflicts(
  db: DB,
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
