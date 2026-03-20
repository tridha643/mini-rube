import { db } from '../src/db';
import { SEED_INTEGRATIONS, upsertIntegrationDefinitions } from '../src/integration-definitions-seed';

async function main() {
  await upsertIntegrationDefinitions(db);
  for (const def of SEED_INTEGRATIONS) {
    console.log(`[seed] Upserted integration: ${def.slug}`);
  }
  console.log('[seed] Done.');
}

main()
  .catch((e) => {
    console.error('[seed] Error:', e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
