// Controllers read the board in airport local time, whatever the browser's
// timezone is. The airport operates in Asia/Singapore (README, domain rule 7).
const AIRPORT_TZ = 'Asia/Singapore';

const time = (d: Date) =>
  d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: AIRPORT_TZ });

// "21 Nov 10:00-11:30"
export function formatBlock(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const day = start.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    timeZone: AIRPORT_TZ,
  });
  return `${day} ${time(start)}-${time(end)}`;
}
