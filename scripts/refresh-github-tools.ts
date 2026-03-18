#!/usr/bin/env bun
/**
 * Refresh GitHub tools in mini-rube (re-fetches from spec and updates DB/index).
 * Run after changing the GitHub connector to pick up new tools like issues/create.
 *
 * Usage: bun run scripts/refresh-github-tools.ts
 */
import { db } from '../src/db';
import { refreshTools } from '../src/services/connect';
import { hydrateRegistry } from '../src/connectors';

async function main() {
  await hydrateRegistry(db);
  await refreshTools(db, 'owner', 'github');
  console.log('[refresh] GitHub tools updated');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
