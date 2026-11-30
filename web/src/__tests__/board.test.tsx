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

  // From the pilot: controllers found it disorienting when a card jumped back
  // after they had let go of it. The card stays where they put it.
  it('keeps the card where the controller put it when the service is busy', async () => {
    serve(() => json({ error: 'stand_conflict', flightConflicts: [ac455], unavailabilities: [] }, 409));
    render(<App />);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Move AC210 to' }), { target: { value: 'B3' } });
    await new Promise((r) => setTimeout(r, 50));
    expect(within(await stand('B3')).queryByRole('article', { name: 'AC210' })).not.toBeNull();
  });
});
