import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../App';

const stands = [
  { id: 'B2', name: 'B2', parentStandId: null, maxWakeCategory: 'narrow' },
  { id: 'B3', name: 'B3', parentStandId: null, maxWakeCategory: 'narrow' },
];

const ac210 = {
  id: 'f-ac210',
  flightNumber: 'AC210',
  flightType: 'arrival',
  aircraftId: 'ac-02',
  standId: 'B2',
  blockStart: '2026-11-21T02:00:00.000Z',
  blockEnd: '2026-11-21T03:30:00.000Z',
};
const ac455 = {
  id: 'f-ac455',
  flightNumber: 'AC455',
  flightType: 'departure',
  aircraftId: 'ac-05',
  standId: 'B3',
  blockStart: '2026-11-21T04:00:00.000Z',
  blockEnd: '2026-11-21T05:00:00.000Z',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Answers the board's requests. `patch` decides what a move gets back.
function serve(patch: (standId: string) => Response) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).replace(/^.*\/api/, '');
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path, body });
      if (method === 'GET' && path === '/stands') return json({ stands });
      if (method === 'GET' && path === '/flights') return json({ flights: [ac210, ac455] });
      if (path === '/flights/check-allocation') return json({ flightConflicts: [], unavailabilities: [] });
      if (method === 'PATCH') return patch(body.standId);
      return json({ error: 'not_found' }, 404);
    }),
  );
  return calls;
}

const stand = (id: string) => screen.findByRole('region', { name: `Stand ${id}` });

describe('stand board', () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => cleanup());

  it('shows each flight on its stand with its block times', async () => {
    serve(() => json(ac210));
    render(<App />);
    const card = await within(await stand('B2')).findByRole('article', { name: 'AC210' });
    expect(card.textContent).toContain('21 Nov 10:00-11:30');
    const other = await within(await stand('B3')).findByRole('article', { name: 'AC455' });
    expect(other.textContent).toContain('21 Nov 12:00-13:00');
  });

  it('moves a flight with the Move menu', async () => {
    const calls = serve((standId) => json({ ...ac210, standId }));
    render(<App />);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Move AC210 to' }), { target: { value: 'B3' } });
    await within(await stand('B3')).findByRole('article', { name: 'AC210' });
    expect(calls).toContainEqual({ method: 'PATCH', path: '/flights/f-ac210', body: { standId: 'B3' } });
  });

  it('moves a flight by drag and drop', async () => {
    const calls = serve((standId) => json({ ...ac210, standId }));
    render(<App />);
    const card = await screen.findByRole('article', { name: 'AC210' });
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
    };
    const target = await stand('B3');
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });
    await within(target).findByRole('article', { name: 'AC210' });
    await waitFor(() =>
      expect(calls).toContainEqual({ method: 'PATCH', path: '/flights/f-ac210', body: { standId: 'B3' } }),
    );
  });

  // README board rules 1 and 2: a refused move leaves the flight on the stand it
  // came from, and the controller is told why. This replaces the pilot-era
  // assertion that a refused card stayed where it was dropped. See DECISIONS.md.
  it('puts the card back and says why when the service refuses a move', async () => {
    serve(() => json({ error: 'stand_conflict', flightConflicts: [ac455], unavailabilities: [] }, 409));
    render(<App />);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Move AC210 to' }), { target: { value: 'B3' } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('AC455');
    expect(within(await stand('B2')).queryByRole('article', { name: 'AC210' })).not.toBeNull();
    expect(within(await stand('B3')).queryByRole('article', { name: 'AC210' })).toBeNull();
  });

  it('names the closure reason when a stand is closed', async () => {
    const closure = {
      id: 'su-1',
      standId: 'B3',
      startAt: '2026-11-21T04:00:00.000Z',
      endAt: '2026-11-21T05:00:00.000Z',
      reason: 'jet bridge maintenance',
    };
    serve(() => json({ error: 'stand_conflict', flightConflicts: [], unavailabilities: [closure] }, 409));
    render(<App />);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Move AC210 to' }), { target: { value: 'B3' } });
    expect((await screen.findByRole('alert')).textContent).toContain('jet bridge maintenance');
  });

  it('puts the card back and raises an alert when the service fails', async () => {
    serve((standId) => (standId === 'B3' ? json({ error: 'boom' }, 500) : json(ac210)));
    render(<App />);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Move AC210 to' }), { target: { value: 'B3' } });
    expect((await screen.findByRole('alert')).textContent).toContain('AC210 could not move to B3');
    expect(within(await stand('B2')).queryByRole('article', { name: 'AC210' })).not.toBeNull();
  });

  it('ignores a dry-run answer that arrives after the drag has ended', async () => {
    serve(() => json(ac210));
    const served = globalThis.fetch;
    // Hold the dry run open, so its answer arrives after the drag is over.
    let answer!: (r: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith('/flights/check-allocation')) {
          return new Promise<Response>((r) => (answer = r));
        }
        return served(input, init);
      }),
    );
    render(<App />);

    const card = await screen.findByRole('article', { name: 'AC210' });
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
    };
    const target = await stand('B3');
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.dragEnd(card);
    answer(json({ flightConflicts: [ac455], unavailabilities: [] }));
    await new Promise((r) => setTimeout(r, 20));

    expect(target.className).not.toContain('taken');
    expect(target.className).not.toContain('free');
  });
});
