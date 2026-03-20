import type { PrismaClient, IntegrationDefinition } from '@prisma/client';
import { safeDecrypt } from '../crypto';

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '';

export interface ResolvedIntegration {
  slug: string;
  displayName: string;
  specUrl: string;
  baseUrl: string;
  authUrl: string;
  tokenUrl: string;
  scopes: string[];
  defaultHeaders: Record<string, string>;
  authHeaderStyle: string;
  clientId: string;
  clientSecret: string;
}

export async function resolveIntegration(
  db: PrismaClient,
  slug: string
): Promise<ResolvedIntegration | null> {
  const def = await db.integrationDefinition.findUnique({ where: { slug } });
  if (!def || !def.enabled) return null;
  return hydrateDefinition(def);
}

export async function listIntegrations(
  db: PrismaClient,
  enabledOnly = true
): Promise<ResolvedIntegration[]> {
  const defs = await db.integrationDefinition.findMany({
    where: enabledOnly ? { enabled: true } : undefined,
    orderBy: { displayName: 'asc' },
  });
  return defs.map(hydrateDefinition);
}

function hydrateDefinition(def: IntegrationDefinition): ResolvedIntegration {
  return {
    slug: def.slug,
    displayName: def.displayName,
    specUrl: def.specUrl,
    baseUrl: def.baseUrl,
    authUrl: def.authUrl,
    tokenUrl: def.tokenUrl,
    scopes: def.scopes,
    defaultHeaders: (def.defaultHeaders as Record<string, string>) || {},
    authHeaderStyle: def.authHeaderStyle,
    clientId: safeDecrypt(def.clientIdEnc, def.clientIdIv, ENCRYPTION_KEY),
    clientSecret: safeDecrypt(def.clientSecretEnc, def.clientSecretIv, ENCRYPTION_KEY),
  };
}
