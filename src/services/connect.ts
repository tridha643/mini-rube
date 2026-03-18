import type { PrismaClient } from '@prisma/client';
import { OpenAPIToolGenerator } from 'mcp-from-openapi';
import { encrypt, decrypt } from '../crypto';
import { resolveIntegration } from './catalog';
import { getConnector, type ResolvedTool } from '../connectors';
import { addToolsToIndex, removeToolsForService } from '../search';
import { assignCluster } from '../clusters';
import { spawnSync } from 'bun';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '';
const NIA_CLUSTERS_DIR = join(homedir(), '.mini-rube', 'nia-clusters');

// ─── Nia CLI helpers ────────────────────────────────────────────────

function niaLocalAdd(folderPath: string): string | null {
  const result = spawnSync(['nia', 'local', 'add', folderPath], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const out = result.stdout.toString();
  const match = out.match(/id:\s*([\w-]+)/);
  return match?.[1] || null;
}

function niaLocalSync(sourceId: string): boolean {
  const result = spawnSync(['nia', 'local', 'sync', sourceId], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return result.exitCode === 0;
}

function niaSourceDelete(sourceId: string): void {
  spawnSync(['nia', 'sources', 'delete', sourceId, '--yes'], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
}

// ─── Build enriched cluster doc ─────────────────────────────────────

function buildClusterDoc(clusterName: string, tools: any[]): string {
  const lines: string[] = [
    `# Cluster: ${clusterName}`,
    '',
    `This cluster contains ${tools.length} tools for ${clusterName.replace(/_/g, ' ')}.`,
    '',
    '## Tools',
    '',
  ];

  for (const t of tools) {
    lines.push(`### ${t.toolId}`);
    lines.push(`- **name**: ${t.name}`);
    lines.push(`- **description**: ${t.description}`);
    lines.push(`- **method**: ${t.method.toUpperCase()} ${t.pathTemplate}`);
    lines.push(`- **service**: ${t.service.service}`);
    lines.push(`- **cluster**: ${t.cluster}`);
    lines.push(`- **toolId**: ${t.toolId}`);

    const schema = t.inputSchema as any;
    const props = schema?.properties || {};
    const required: string[] = schema?.required || [];
    if (required.length > 0) lines.push(`- **required_inputs**: ${required.join(', ')}`);
    const optional = Object.keys(props).filter((k) => !required.includes(k));
    if (optional.length > 0) lines.push(`- **optional_inputs**: ${optional.slice(0, 10).join(', ')}`);
    lines.push('');
  }

  return lines.join('\n');
}

// ─── rebuildClusters ────────────────────────────────────────────────

export async function rebuildClusters(
  db: PrismaClient,
  userId: string,
  clusterNames: string[]
): Promise<void> {
  for (const clusterName of clusterNames) {
    try {
      const tools = await db.serviceTool.findMany({
        where: { cluster: clusterName, service: { userId, status: 'ACTIVE' } },
        include: { service: true },
      });

      if (tools.length === 0) {
        const existing = await db.niaCluster.findUnique({
          where: { userId_clusterName: { userId, clusterName } },
        });
        if (existing) {
          niaSourceDelete(existing.niaSourceId);
          await db.niaCluster.delete({ where: { id: existing.id } });
        }
        continue;
      }

      const clusterDir = join(NIA_CLUSTERS_DIR, userId, clusterName);
      mkdirSync(clusterDir, { recursive: true });
      const doc = buildClusterDoc(clusterName, tools);
      writeFileSync(join(clusterDir, 'tools.md'), doc, 'utf8');

      const newSourceId = niaLocalAdd(clusterDir);
      if (!newSourceId) {
        console.error(`[Nia] Failed to add local source for cluster ${clusterName}`);
        continue;
      }

      niaLocalSync(newSourceId);

      const old = await db.niaCluster.findUnique({
        where: { userId_clusterName: { userId, clusterName } },
      });

      await db.niaCluster.upsert({
        where: { userId_clusterName: { userId, clusterName } },
        create: { userId, clusterName, niaSourceId: newSourceId },
        update: { niaSourceId: newSourceId },
      });

      if (old && old.niaSourceId !== newSourceId) {
        niaSourceDelete(old.niaSourceId);
      }
    } catch (err) {
      console.error(`[rebuildClusters] Error for cluster ${clusterName}:`, err);
    }
  }
}

// ─── Generic fallback: resolve tools without a connector ────────────

async function resolveToolsGeneric(specUrl: string, baseUrl: string): Promise<ResolvedTool[]> {
  let generator: OpenAPIToolGenerator;
  if (specUrl.startsWith('http://') || specUrl.startsWith('https://')) {
    generator = await OpenAPIToolGenerator.fromURL(specUrl, { baseUrl, validate: false });
  } else {
    generator = await OpenAPIToolGenerator.fromFile(specUrl, { baseUrl, validate: false });
  }

  const raw = await generator.generateTools({ includeDeprecated: false });

  return raw.map((t) => ({
    name: t.name,
    operationId: t.metadata?.operationId,
    description: t.description || '',
    method: (t.metadata?.method || 'get').toLowerCase(),
    pathTemplate: t.metadata?.path || '',
    inputSchema: t.inputSchema || {},
    mapper: (t.mapper || []).map((m: any) => ({
      inputKey: m.inputKey,
      type: m.type,
      key: m.key,
      required: m.required,
    })),
    metadata: t.metadata || {},
  }));
}

// ─── connectService ──────────────────────────────────────────────────

export async function connectService(
  db: PrismaClient,
  userId: string,
  serviceName: string,
  accessToken: string
): Promise<void> {
  const integration = await resolveIntegration(db, serviceName);
  if (!integration) throw new Error(`Unknown or disabled integration: ${serviceName}`);

  const integrationDef = await db.integrationDefinition.findUnique({ where: { slug: serviceName } });
  const connector = getConnector(serviceName);

  console.log(`[connect] Fetching tools for ${serviceName}${connector ? ' (connector)' : ' (generic)'}...`);

  let resolvedTools: ResolvedTool[];
  try {
    if (connector) {
      resolvedTools = await connector.resolveSpec();
      resolvedTools = connector.filterTools(resolvedTools);
    } else {
      resolvedTools = await resolveToolsGeneric(integration.specUrl, integration.baseUrl);
    }
  } catch (err) {
    console.error(`[connect] Failed to resolve tools for ${serviceName}:`, err);
    throw err;
  }

  const { encrypted, iv } = encrypt(accessToken, ENCRYPTION_KEY);

  const connected = await db.$transaction(async (tx) => {
    const svc = await tx.connectedService.upsert({
      where: { userId_service: { userId, service: serviceName } },
      create: {
        userId,
        service: serviceName,
        integrationId: integrationDef?.id,
        specUrl: integration.specUrl,
        baseUrl: integration.baseUrl,
        apiKeyEncrypted: encrypted,
        apiKeyIv: iv,
        toolCount: resolvedTools.length,
        status: 'ACTIVE',
        indexingStatus: 'PENDING',
      },
      update: {
        integrationId: integrationDef?.id,
        apiKeyEncrypted: encrypted,
        apiKeyIv: iv,
        toolCount: resolvedTools.length,
        status: 'ACTIVE',
        indexingStatus: 'PENDING',
      },
    });

    await tx.serviceTool.deleteMany({ where: { serviceId: svc.id } });
    await tx.serviceTool.createMany({
      data: resolvedTools.map((t) => ({
        serviceId: svc.id,
        toolId: `${serviceName}__${t.operationId || t.name}`,
        name: t.name,
        description: t.description.slice(0, 500),
        method: t.method,
        pathTemplate: t.pathTemplate,
        inputSchema: t.inputSchema,
        mapper: t.mapper as any,
        metadata: t.metadata as any,
        cluster: assignCluster({
          name: t.name,
          description: t.description,
          pathTemplate: t.pathTemplate,
        }),
      })),
    });

    return svc;
  });

  console.log(`[connect] ${resolvedTools.length} tools stored for ${serviceName}`);

  const oramaDocs = resolvedTools.map((t) => {
    const cluster = assignCluster({ name: t.name, description: t.description, pathTemplate: t.pathTemplate });
    return {
      toolId: `${serviceName}__${t.operationId || t.name}`,
      name: t.name,
      description: t.description.slice(0, 500),
      service: serviceName,
      cluster,
      method: t.method,
      pathTemplate: t.pathTemplate,
    };
  });

  try {
    await addToolsToIndex(oramaDocs);
    await db.connectedService.update({
      where: { id: connected.id },
      data: { indexingStatus: 'INDEXED' },
    });
    console.log(`[connect] Orama index updated: ${oramaDocs.length} tools for ${serviceName}`);
  } catch (err) {
    console.error('[connect] Orama indexing failed:', err);
    await db.connectedService.update({
      where: { id: connected.id },
      data: { indexingStatus: 'INDEX_FAILED' },
    });
  }

  const affectedClusters = [...new Set(oramaDocs.map((t) => t.cluster))];
  rebuildClusters(db, userId, affectedClusters).catch((err) => {
    console.error('[connect] Nia cluster rebuild failed (non-critical):', err);
  });
}

// ─── refreshTools ────────────────────────────────────────────────────

export async function refreshTools(
  db: PrismaClient,
  userId: string,
  serviceName: string
): Promise<void> {
  const token = await getDecryptedToken(db, userId, serviceName);
  await connectService(db, userId, serviceName, token);
}

// ─── revokeService ───────────────────────────────────────────────────

export async function revokeService(
  db: PrismaClient,
  userId: string,
  serviceName: string
): Promise<void> {
  const svc = await db.connectedService.findUnique({
    where: { userId_service: { userId, service: serviceName } },
    include: { tools: true },
  });
  if (!svc) throw new Error(`Service not found: ${serviceName}`);

  const affectedClusters = [...new Set(svc.tools.map((t) => t.cluster))];

  await db.connectedService.update({
    where: { id: svc.id },
    data: { status: 'REVOKED' },
  });

  const removed = await removeToolsForService(serviceName);
  console.log(`[revoke] Removed ${removed} tools from Orama index for ${serviceName}`);

  await rebuildClusters(db, userId, affectedClusters);
}

// ─── getDecryptedToken ───────────────────────────────────────────────

export async function getDecryptedToken(
  db: PrismaClient,
  userId: string,
  serviceName: string
): Promise<string> {
  const svc = await db.connectedService.findUnique({
    where: { userId_service: { userId, service: serviceName } },
  });
  if (!svc) throw new Error(`Service not connected: ${serviceName}`);
  return decrypt(svc.apiKeyEncrypted, svc.apiKeyIv, ENCRYPTION_KEY);
}
