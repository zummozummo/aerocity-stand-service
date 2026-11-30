/**
 * Time helpers.
 *
 * The airport runs on Asia/Singapore time (UTC+8, no DST). The database stores
 * UTC in `timestamp without time zone` columns.
 */

// Parses an ISO-8601 timestamp from the API and returns a Date in UTC.
export function parseIsoToUtc(input: string): Date {
  return new Date(input);
}

// Formats a UTC Date for API output as ISO-8601.
export function formatUtcAsIso(d: Date): string {
  return d.toISOString();
}
