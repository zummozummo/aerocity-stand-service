import { afterAll } from 'vitest';
import { sqlClient } from '../src/db/client';

// Note: the `test` script pins TZ=UTC so date assertions give the same result
// on every laptop and in CI.

afterAll(async () => {
  await sqlClient.end({ timeout: 5 });
});
