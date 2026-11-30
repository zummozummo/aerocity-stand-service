import { describe, it, expect, beforeAll } from 'vitest';
import { db } from '../src/db/client';
import { flights, standUnavailability } from '../src/db/schema';
import { findAllocationConflicts } from '../src/lib/conflicts';
import { resetDb, T } from './fixtures';

beforeAll(async () => {
  await resetDb();

  await db.insert(flights).values([
    {
      id: 'tf-1',
      flightNumber: 'T100',
      flightType: 'arrival',
      aircraftId: 'ac-n1',
      standId: 'S1',
      blockStart: T('2026-12-01T10:00:00'),
      blockEnd: T('2026-12-01T11:00:00'),
    },
    {
      id: 'tf-cancelled',
      flightNumber: 'T999',
      flightType: 'arrival',
      aircraftId: 'ac-n2',
      standId: 'S1',
      blockStart: T('2026-12-01T06:00:00'),
      blockEnd: T('2026-12-01T07:00:00'),
      deletedAt: T('2026-11-30T00:00:00'),
    },
    {
      id: 'tf-tow',
      flightNumber: 'TOW1',
      flightType: 'towing',
      aircraftId: 'ac-n2',
      standId: 'S2',
      blockStart: T('2026-12-01T10:00:00'),
      blockEnd: T('2026-12-01T10:20:00'),
    },
    {
      id: 'tf-wide',
      flightNumber: 'T500',
      flightType: 'arrival',
      aircraftId: 'ac-w1',
      standId: 'M1',
      blockStart: T('2026-12-01T14:00:00'),
      blockEnd: T('2026-12-01T16:00:00'),
    },
  ]);

  await db.insert(standUnavailability).values([
    {
      id: 'tu-1',
      standId: 'M1L',
      startAt: T('2026-12-02T08:00:00'),
      endAt: T('2026-12-02T18:00:00'),
      reason: 'repaint',
    },
  ]);
});

const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

describe('findAllocationConflicts', () => {
  it('detects an overlap on the same stand', async () => {
    const result = await findAllocationConflicts(db, {
      standId: 'S1',
      blockStart: T('2026-12-01T10:30:00'),
      blockEnd: T('2026-12-01T11:30:00'),
    });
    expect(ids(result.flightConflicts)).toEqual(['tf-1']);
  });

  it('does not flag back-to-back flights (one ends at 11:00, the next starts at 11:00)', async () => {
    const result = await findAllocationConflicts(db, {
      standId: 'S1',
      blockStart: T('2026-12-01T11:00:00'),
      blockEnd: T('2026-12-01T12:00:00'),
    });
    expect(result.flightConflicts).toEqual([]);
  });

  it('ignores cancelled flights', async () => {
    const result = await findAllocationConflicts(db, {
      standId: 'S1',
      blockStart: T('2026-12-01T06:30:00'),
      blockEnd: T('2026-12-01T06:45:00'),
    });
    expect(result.flightConflicts).toEqual([]);
  });

  it('counts towing flights', async () => {
    const result = await findAllocationConflicts(db, {
      standId: 'S2',
      blockStart: T('2026-12-01T10:10:00'),
      blockEnd: T('2026-12-01T11:00:00'),
    });
    expect(ids(result.flightConflicts)).toEqual(['tf-tow']);
  });

  it('treats a MARS parent and its sub-stands as mutually exclusive', async () => {
    const result = await findAllocationConflicts(db, {
      standId: 'M1L',
      blockStart: T('2026-12-01T15:00:00'),
      blockEnd: T('2026-12-01T15:30:00'),
    });
    expect(ids(result.flightConflicts)).toEqual(['tf-wide']);
  });

  it('reports a closure on a sub-stand when the parent is requested', async () => {
    const result = await findAllocationConflicts(db, {
      standId: 'M1',
      blockStart: T('2026-12-02T09:00:00'),
      blockEnd: T('2026-12-02T10:00:00'),
    });
    expect(result.flightConflicts).toEqual([]);
    expect(ids(result.unavailabilities)).toEqual(['tu-1']);
  });

  it('respects excludeFlightId', async () => {
    const result = await findAllocationConflicts(db, {
      standId: 'S1',
      blockStart: T('2026-12-01T10:30:00'),
      blockEnd: T('2026-12-01T11:30:00'),
      excludeFlightId: 'tf-1',
    });
    expect(result.flightConflicts).toEqual([]);
  });
});
