// Controllers read the board in airport local time.

const time = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// "21 Nov 10:00-11:30"
export function formatBlock(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const day = start.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  return `${day} ${time(start)}-${time(end)}`;
}
