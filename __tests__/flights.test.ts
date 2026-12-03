import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/app';
import { resetDb } from './fixtures';

const app = createApp();

const json = (method: string, body: unknown) => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const newFlight = (overrides: Record<string, unknown> = {}) => ({
  flightNumber: 'T200',
  flightType: 'arrival',
  aircraftId: 'ac-n1',
  standId: 'S1',
  blockStart: '2026-12-01T10:00:00+08:00',
  blockEnd: '2026-12-01T11:00:00+08:00',
  ...overrides,
});

async function create(overrides: Record<string, unknown> = {}) {
  const res = await app.request('/flights', json('POST', newFlight(overrides)));
  return { res, body: (await res.json()) as Record<string, any> };
}

beforeEach(resetDb);

describe('POST /flights', () => {
  it('creates a flight and returns it', async () => {
    const { res, body } = await create();
    expect(res.status).toBe(201);
    expect(body.standId).toBe('S1');
    // 10:00 in Singapore is 02:00 UTC.
    expect(body.blockStart).toBe('2026-12-01T02:00:00.000Z');
  });

  it('rejects an overlapping flight with 409', async () => {
    await create();
    const { res, body } = await create({
      flightNumber: 'T201',
      aircraftId: 'ac-n2',
      blockStart: '2026-12-01T10:30:00+08:00',
      blockEnd: '2026-12-01T11:30:00+08:00',
    });
    expect(res.status).toBe(409);
    expect(body.error).toBe('stand_conflict');
    expect(body.flightConflicts).toHaveLength(1);
  });

  it('accepts timestamps without an offset (the AODB feed sends them this way)', async () => {
    const { res, body } = await create({
      blockStart: '2026-12-01T10:00:00',
      blockEnd: '2026-12-01T11:00:00',
    });
    expect(res.status).toBe(201);
    // No zone means airport local time (UTC+8), whatever the machine's timezone.
    expect(body.blockStart).toBe('2026-12-01T02:00:00.000Z');
    expect(body.blockEnd).toBe('2026-12-01T03:00:00.000Z');
  });

  it('rejects a body with missing fields', async () => {
    const res = await app.request('/flights', json('POST', { flightNumber: 'T1' }));
    expect(res.status).toBe(400);
  });
});

describe('PATCH /flights/:id', () => {
  it('re-times a flight without conflicting with itself', async () => {
    const { body: flight } = await create();
    const res = await app.request(
      `/flights/${flight.id}`,
      json('PATCH', { blockEnd: '2026-12-01T11:30:00+08:00' }),
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).blockEnd).toBe('2026-12-01T03:30:00.000Z');
  });

  it('rejects a re-time that runs into the next flight', async () => {
    const { body: first } = await create();
    await create({
      flightNumber: 'T201',
      aircraftId: 'ac-n2',
      blockStart: '2026-12-01T11:00:00+08:00',
      blockEnd: '2026-12-01T12:00:00+08:00',
    });
    const res = await app.request(
      `/flights/${first.id}`,
      json('PATCH', { blockEnd: '2026-12-01T11:30:00+08:00' }),
    );
    expect(res.status).toBe(409);
  });

  it('returns 404 for an unknown flight', async () => {
    const res = await app.request('/flights/nope', json('PATCH', { standId: 'S2' }));
    expect(res.status).toBe(404);
  });
});

describe('cancel and restore', () => {
  it('frees the stand on cancel and brings the flight back on restore', async () => {
    const { body: flight } = await create();

    const cancelled = await app.request(`/flights/${flight.id}`, { method: 'DELETE' });
    expect(cancelled.status).toBe(204);

    const list1 = (await (await app.request('/flights')).json()) as any;
    expect(list1.flights).toHaveLength(0);

    const restored = await app.request(`/flights/${flight.id}/restore`, { method: 'POST' });
    expect(restored.status).toBe(200);

    const list2 = (await (await app.request('/flights')).json()) as any;
    expect(list2.flights).toHaveLength(1);
  });
});

describe('POST /flights/check-allocation', () => {
  it('returns flight conflicts and closures separately', async () => {
    await create();
    const res = await app.request(
      '/flights/check-allocation',
      json('POST', {
        standId: 'S1',
        blockStart: '2026-12-01T10:30:00+08:00',
        blockEnd: '2026-12-01T10:45:00+08:00',
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.flightConflicts).toHaveLength(1);
    expect(body.unavailabilities).toEqual([]);
  });

  it('reports a free stand as free', async () => {
    const res = await app.request(
      '/flights/check-allocation',
      json('POST', {
        standId: 'S2',
        blockStart: '2026-12-01T10:30:00+08:00',
        blockEnd: '2026-12-01T10:45:00+08:00',
      }),
    );
    const body = (await res.json()) as any;
    expect(body).toEqual({ flightConflicts: [], unavailabilities: [] });
  });
});

describe('write integrity', () => {
  it('lets only one of several simultaneous bookings for the same stand through', async () => {
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        create({
          flightNumber: `T3${n}0`,
          aircraftId: 'ac-n1',
          blockStart: `2026-12-01T10:${String(n * 5).padStart(2, '0')}:00+08:00`,
          blockEnd: '2026-12-01T11:45:00+08:00',
        }),
      ),
    );

    const statuses = results.map((r) => r.res.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409]);
    const list = (await (await app.request('/flights')).json()) as any;
    const onS1 = list.flights.filter((f: any) => f.standId === 'S1' && f.flightNumber !== 'T100');
    expect(onS1).toHaveLength(1);
  });

  it('refuses a move onto a stand that is occupied at that time', async () => {
    const { body: onS1 } = await create({ flightNumber: 'T401', standId: 'S1' });
    const { body: onS2 } = await create({ flightNumber: 'T402', standId: 'S2' });

    const res = await app.request(`/flights/${onS2.id}`, json('PATCH', { standId: 'S1' }));
    expect(res.status).toBe(409);
    const body = (await res.json()) as any;
    expect(body.flightConflicts.map((f: any) => f.id)).toEqual([onS1.id]);

    const list = (await (await app.request('/flights')).json()) as any;
    expect(list.flights.find((f: any) => f.id === onS2.id).standId).toBe('S2');
  });

  it('refuses to restore a cancelled flight into a conflict', async () => {
    const { body: cancelled } = await create({ flightNumber: 'T501', standId: 'S1' });
    await app.request(`/flights/${cancelled.id}`, { method: 'DELETE' });
    await create({ flightNumber: 'T502', standId: 'S1' });

    const res = await app.request(`/flights/${cancelled.id}/restore`, { method: 'POST' });
    expect(res.status).toBe(409);

    const list = (await (await app.request('/flights')).json()) as any;
    expect(list.flights.map((f: any) => f.id)).not.toContain(cancelled.id);
  });
});

describe('input checks', () => {
  it('rejects a timestamp that is not a time with 400, not 500', async () => {
    const { res } = await create({ blockStart: 'not-a-date' });
    expect(res.status).toBe(400);
  });

  it('rejects a flight that ends before it starts', async () => {
    const { res } = await create({
      blockStart: '2026-12-01T11:00:00+08:00',
      blockEnd: '2026-12-01T10:00:00+08:00',
    });
    expect(res.status).toBe(400);
  });

  it('rejects an unknown stand with 400', async () => {
    const { res } = await create({ standId: 'ZZ9' });
    expect(res.status).toBe(400);
  });

  it('rejects an unknown aircraft with 400', async () => {
    const { res } = await create({ aircraftId: 'ac-missing' });
    expect(res.status).toBe(400);
  });

  it('rejects a re-time that leaves the flight ending before it starts', async () => {
    const { body: flight } = await create({ standId: 'S1' });
    const res = await app.request(
      `/flights/${flight.id}`,
      json('PATCH', { blockEnd: '2026-12-01T09:00:00+08:00' }),
    );
    expect(res.status).toBe(400);
  });

  it('rejects a move to an unknown stand with 400', async () => {
    const { body: flight } = await create({ standId: 'S1' });
    const res = await app.request(`/flights/${flight.id}`, json('PATCH', { standId: 'ZZ9' }));
    expect(res.status).toBe(400);
  });

  it('check-allocation rejects an unknown stand and a bad window with 400', async () => {
    const unknown = await app.request(
      '/flights/check-allocation',
      json('POST', {
        standId: 'ZZ9',
        blockStart: '2026-12-01T10:00:00Z',
        blockEnd: '2026-12-01T11:00:00Z',
      }),
    );
    expect(unknown.status).toBe(400);

    const backwards = await app.request(
      '/flights/check-allocation',
      json('POST', {
        standId: 'S1',
        blockStart: '2026-12-01T11:00:00Z',
        blockEnd: '2026-12-01T10:00:00Z',
      }),
    );
    expect(backwards.status).toBe(400);
  });
});
