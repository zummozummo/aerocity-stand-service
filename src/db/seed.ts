// Loads data/production-snapshot.sql into the current database.
import { sqlClient } from './client';
import { loadSnapshot } from './migrate';

loadSnapshot()
  .then(() => sqlClient.end())
  .catch(async (e) => {
    console.error(e);
    await sqlClient.end();
    process.exit(1);
  });
