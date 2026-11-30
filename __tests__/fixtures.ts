import { db } from '../src/db/client';
import { aircrafts, flights, stands, standUnavailability } from '../src/db/schema';

/** A UTC instant from a wall-clock string, e.g. T('2026-12-01T10:00:00'). */
export const T = (iso: string) => new Date(iso + 'Z');

export async function resetDb() {
  await db.delete(standUnavailability);
  await db.delete(flights);
  await db.delete(stands);
  await db.delete(aircrafts);

  await db.insert(aircrafts).values([
    { id: 'ac-n1', registration: 'T-NAA', wakeCategory: 'narrow' },
    { id: 'ac-n2', registration: 'T-NAB', wakeCategory: 'narrow' },
    { id: 'ac-w1', registration: 'T-WAA', wakeCategory: 'wide' },
  ]);

  await db.insert(stands).values([
    { id: 'M1', name: 'M1', parentStandId: null, maxWakeCategory: 'wide' },
    { id: 'M1L', name: 'M1L', parentStandId: 'M1', maxWakeCategory: 'narrow' },
    { id: 'M1R', name: 'M1R', parentStandId: 'M1', maxWakeCategory: 'narrow' },
    { id: 'S1', name: 'S1', parentStandId: null, maxWakeCategory: 'narrow' },
    { id: 'S2', name: 'S2', parentStandId: null, maxWakeCategory: 'narrow' },
  ]);
}
