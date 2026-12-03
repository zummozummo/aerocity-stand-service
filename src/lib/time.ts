/**
 * Time helpers.
 *
 * The airport runs on Asia/Singapore time (UTC+8, no DST). The database stores
 * UTC in `timestamp without time zone` columns.
 */

// Airport local time. Used for timestamps that carry no zone (the AODB feed
// sends them this way), so their meaning never depends on the machine's timezone.
const AIRPORT_OFFSET = '+08:00';

// Ends in 'Z' or an offset such as +08:00, +0800 or -05:00.
const HAS_ZONE = /(Z|[+-]\d{2}:?\d{2})$/i;

// Parses an ISO-8601 timestamp from the API and returns a Date in UTC.
// A timestamp with a zone is taken as written. One without a zone is airport
// local time. The server's own timezone is never used.
export function parseIsoToUtc(input: string): Date {
  return new Date(HAS_ZONE.test(input) ? input : input + AIRPORT_OFFSET);
}

// Formats a UTC Date for API output as ISO-8601.
export function formatUtcAsIso(d: Date): string {
  return d.toISOString();
}
