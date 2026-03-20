import { create, insert, remove, search, insertMultiple, count } from '@orama/orama';
import type { Results, OramaPlugin } from '@orama/orama';
import type { PrismaClient } from '@prisma/client';

export interface ToolResult {
  toolId: string;
  name: string;
  description: string;
  service: string;
  cluster: string;
}

type ToolDoc = {
  toolId: string;
  name: string;
  description: string;
  service: string;
  cluster: string;
  method: string;
  pathTemplate: string;
};

const BM25_PARAMS = { k: 1.5, b: 0.75, d: 0.5 } as const;

function rerankerPlugin(): OramaPlugin {
  return {
    name: 'tool-reranker',
    afterSearch(_db: any, params: any, _lang: any, results: any) {
      if (!params.term || results.hits.length === 0) return;

      const intent = (params.term as string).toLowerCase();
      const intentTokens = intent.split(/\s+/).filter(Boolean);

      for (const hit of results.hits) {
        const doc = hit.document;
        let bonus = 0;

        const nameL = doc.name.toLowerCase();
        const descL = doc.description.toLowerCase();
        const svcL = doc.service.toLowerCase();
        const tidL = doc.toolId.toLowerCase();

        // Exact substring match on name or toolId
        if (nameL.includes(intent) || tidL.includes(intent)) bonus += 15;

        // Service name appears in intent (e.g. "linear" in "create linear issue")
        if (intent.includes(svcL)) bonus += 10;

        // Token-level overlap: reward each intent token found in name/description
        for (const tok of intentTokens) {
          if (nameL.includes(tok)) bonus += 3;
          if (descL.includes(tok)) bonus += 1;
        }

        // Penalize overly generic tools (long pathTemplates with many segments)
        const segments = doc.pathTemplate.split('/').filter(Boolean).length;
        if (segments > 5) bonus -= 2;

        hit.score += bonus;
      }

      results.hits.sort((a: any, b: any) => b.score - a.score);
    },
  };
}

const oramaDb = create({
  schema: {
    toolId: 'string',
    name: 'string',
    description: 'string',
    service: 'string',
    cluster: 'string',
    method: 'string',
    pathTemplate: 'string',
  },
  plugins: [rerankerPlugin()],
});

const indexedIds = new Map<string, string>();

export async function syncToolsToIndex(db: PrismaClient, userId: string): Promise<number> {
  const tools = await db.serviceTool.findMany({
    where: { service: { userId, status: 'ACTIVE' } },
    include: { service: true },
  });

  for (const [, oramaId] of indexedIds) {
    try { remove(oramaDb, oramaId); } catch { /* already gone */ }
  }
  indexedIds.clear();

  if (tools.length === 0) return 0;

  const docs = tools.map((t) => ({
    toolId: t.toolId,
    name: t.name,
    description: t.description,
    service: t.service.service,
    cluster: t.cluster,
    method: t.method,
    pathTemplate: t.pathTemplate,
  }));

  const ids = await insertMultiple(oramaDb, docs);
  for (let i = 0; i < tools.length; i++) {
    const tool = tools[i];
    const id = ids[i];
    if (tool && id) indexedIds.set(tool.toolId, id);
  }

  console.log(`[orama] Indexed ${tools.length} tools for user ${userId}`);
  return tools.length;
}

export async function addToolsToIndex(tools: Array<ToolDoc>): Promise<void> {
  for (const t of tools) {
    const existing = indexedIds.get(t.toolId);
    if (existing) {
      try { remove(oramaDb, existing); } catch { /* ok */ }
      indexedIds.delete(t.toolId);
    }
  }
  const ids = await insertMultiple(oramaDb, tools);
  for (let i = 0; i < tools.length; i++) {
    const id = ids[i];
    const tool = tools[i];
    if (id && tool) indexedIds.set(tool.toolId, id);
  }
}

export async function removeToolsForService(serviceName: string): Promise<number> {
  const prefix = `${serviceName}__`;
  const matches: [string, string][] = [];
  for (const [toolId, oramaId] of indexedIds) {
    if (toolId.startsWith(prefix)) matches.push([toolId, oramaId]);
  }
  for (const [toolId, oramaId] of matches) {
    try { remove(oramaDb, oramaId); } catch { /* already gone */ }
    indexedIds.delete(toolId);
  }
  return matches.length;
}

/**
 * Extracts a service name from the intent if present (e.g. "linear", "github").
 * Used to run a targeted follow-up search scoped to that service.
 */
function extractServiceHint(intent: string): string | null {
  const known = ['linear', 'github', 'notion', 'slack'];
  const lower = intent.toLowerCase();
  for (const svc of known) {
    if (lower.includes(svc)) return svc;
  }
  return null;
}

export async function searchTools(
  db: PrismaClient,
  intent: string,
  _userId: string
): Promise<ToolResult[]> {
  const indexed = await count(oramaDb);
  if (indexed === 0) return [];

  type SchemaKeys = 'name' | 'toolId' | 'description' | 'service' | 'cluster' | 'method' | 'pathTemplate';
  const searchProperties: SchemaKeys[] = ['name', 'description', 'cluster', 'service'];
  const baseParams = {
    properties: searchProperties,
    boost: { name: 3, description: 2, cluster: 1.5, service: 1 },
    relevance: BM25_PARAMS,
  } as const;

  // Pass 1 + 2 in parallel: broad fuzzy and tight exact-match
  const [broad, exact] = await Promise.all([
    search(oramaDb, { ...baseParams, term: intent, tolerance: 2, threshold: 0, limit: 20 } as any),
    search(oramaDb, { ...baseParams, term: intent, exact: true, tolerance: 0, threshold: 0, limit: 10 } as any),
  ]);

  // Pass 3: if intent mentions a known service, search scoped to that service
  const svcHint = extractServiceHint(intent);
  let svcResults: typeof broad | null = null;
  if (svcHint) {
    svcResults = await search(oramaDb, {
      ...baseParams,
      term: intent,
      tolerance: 1,
      threshold: 0,
      limit: 10,
      where: { service: svcHint },
    } as any);
  }

  // Merge & deduplicate: exact > service-scoped > broad
  const seen = new Set<string>();
  const merged: ToolResult[] = [];

  for (const source of [exact, svcResults, broad]) {
    if (!source) continue;
    for (const hit of source.hits) {
      const tid = hit.document.toolId;
      if (seen.has(tid)) continue;
      seen.add(tid);
      merged.push({
        toolId: tid,
        name: hit.document.name,
        description: hit.document.description,
        service: hit.document.service,
        cluster: hit.document.cluster,
      });
    }
  }

  return merged.slice(0, 10);
}

export function getIndexStats(): { totalIndexed: number; services: Record<string, number> } {
  const services: Record<string, number> = {};
  for (const [toolId] of indexedIds) {
    const svc = toolId.split('__')[0] ?? 'unknown';
    services[svc] = (services[svc] ?? 0) + 1;
  }
  return { totalIndexed: indexedIds.size, services };
}
