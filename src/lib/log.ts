// One line per event: `<iso time> INFO req=<id> <message>`.
// Silent under test so the test output stays readable.
const silent = Boolean(process.env.VITEST);

export function log(requestId: string, message: string): void {
  if (silent) return;
  console.log(`${new Date().toISOString()} INFO req=${requestId} ${message}`);
}
