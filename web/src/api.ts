// Client for the stand allocation service. See "API contract" in the README.

export interface Flight {
  id: string;
  flightNumber: string;
  flightType: 'arrival' | 'departure' | 'towing';
  aircraftId: string;
  standId: string;
  blockStart: string;
  blockEnd: string;
}

export interface Stand {
  id: string;
  name: string;
  parentStandId: string | null;
  maxWakeCategory: string;
}

export interface StandUnavailability {
  id: string;
  standId: string;
  startAt: string;
  endAt: string;
  reason: string;
}

export interface AllocationConflicts {
  flightConflicts: Flight[];
  unavailabilities: StandUnavailability[];
}

const BASE = '/api';
const headers = { 'content-type': 'application/json', 'x-client': 'ops-ui' };

export async function getStands(): Promise<Stand[]> {
  const res = await fetch(`${BASE}/stands`, { headers });
  return (await res.json()).stands;
}

export async function getFlights(): Promise<Flight[]> {
  const res = await fetch(`${BASE}/flights`, { headers });
  return (await res.json()).flights;
}

export async function checkAllocation(query: {
  standId: string;
  blockStart: string;
  blockEnd: string;
  excludeFlightId?: string;
}): Promise<AllocationConflicts> {
  const res = await fetch(`${BASE}/flights/check-allocation`, {
    method: 'POST',
    headers,
    body: JSON.stringify(query),
  });
  return res.json();
}

export async function moveFlight(id: string, standId: string): Promise<Flight> {
  const res = await fetch(`${BASE}/flights/${id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ standId }),
  });
  return res.json();
}
