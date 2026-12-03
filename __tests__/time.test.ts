import { describe, it, expect } from 'vitest';
import { parseIsoToUtc } from '../src/lib/time';

// These check the instant, not the wall clock, so they hold on any machine timezone.
describe('parseIsoToUtc', () => {
  it('reads a time with no zone as airport local time (UTC+8)', () => {
    expect(parseIsoToUtc('2026-12-01T10:00:00').toISOString()).toBe('2026-12-01T02:00:00.000Z');
  });

  it('takes a time with Z as UTC', () => {
    expect(parseIsoToUtc('2026-12-01T02:00:00Z').toISOString()).toBe('2026-12-01T02:00:00.000Z');
  });

  it('takes a time with an offset as written', () => {
    expect(parseIsoToUtc('2026-12-01T10:00:00+08:00').toISOString()).toBe(
      '2026-12-01T02:00:00.000Z',
    );
    expect(parseIsoToUtc('2026-12-01T10:00:00+0800').toISOString()).toBe(
      '2026-12-01T02:00:00.000Z',
    );
    expect(parseIsoToUtc('2026-12-01T00:00:00-05:00').toISOString()).toBe(
      '2026-12-01T05:00:00.000Z',
    );
  });

  it('keeps milliseconds when present and without a zone', () => {
    expect(parseIsoToUtc('2026-12-01T10:00:00.250').toISOString()).toBe('2026-12-01T02:00:00.250Z');
  });

  it('returns an invalid date for text that is not a time', () => {
    expect(Number.isNaN(parseIsoToUtc('not-a-date').getTime())).toBe(true);
  });
});
