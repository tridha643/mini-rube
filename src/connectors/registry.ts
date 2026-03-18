import type { PrismaClient } from '@prisma/client';
import type { Connector, ConnectorConfig } from './base';
import { GenericConnector } from './base';
import { GitHubConnector } from './github';
import { LinearConnector } from './linear';
import { NotionConnector } from './notion';
import { SlackConnector } from './slack';
import { decrypt } from '../crypto';

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '';

const BUILTIN_CONNECTORS: Connector[] = [
  new GitHubConnector(),
  new LinearConnector(),
  new NotionConnector(),
  new SlackConnector(),
];

class ConnectorRegistry {
  private connectors = new Map<string, Connector>();

  register(connector: Connector): void {
    this.connectors.set(connector.config.slug, connector);
  }

  get(slug: string): Connector | undefined {
    return this.connectors.get(slug);
  }

  list(): Connector[] {
    return [...this.connectors.values()];
  }

  has(slug: string): boolean {
    return this.connectors.has(slug);
  }

  /**
   * Load IntegrationDefinitions from the database and merge with built-in connectors.
   * Built-in connectors get their config updated with DB credentials/URLs.
   * DB-only integrations get a GenericConnector.
   */
  async hydrate(db: PrismaClient): Promise<void> {
    for (const connector of BUILTIN_CONNECTORS) {
      this.connectors.set(connector.config.slug, connector);
    }

    const defs = await db.integrationDefinition.findMany({ where: { enabled: true } });

    for (const def of defs) {
      const existing = this.connectors.get(def.slug);

      if (existing) {
        const merged = mergeDbConfig(existing, def);
        this.connectors.set(def.slug, merged);
      } else {
        const config = dbDefToConfig(def);
        this.connectors.set(def.slug, new GenericConnector(config));
      }
    }

    console.log(
      `[registry] ${this.connectors.size} connectors loaded (${BUILTIN_CONNECTORS.length} built-in, ${defs.length} from DB)`,
    );
  }
}

function safeDecrypt(enc: string, iv: string): string {
  if (!enc || !iv || !ENCRYPTION_KEY) return '';
  try {
    return decrypt(enc, iv, ENCRYPTION_KEY);
  } catch {
    return '';
  }
}

function dbDefToConfig(def: any): ConnectorConfig {
  return {
    slug: def.slug,
    displayName: def.displayName,
    specUrl: def.specUrl,
    baseUrl: def.baseUrl,
    authType: (def.authType as ConnectorConfig['authType']) || 'oauth2',
    authUrl: def.authUrl,
    tokenUrl: def.tokenUrl,
    scopes: def.scopes || [],
    authHeaderStyle: def.authHeaderStyle || 'bearer',
    defaultHeaders: (def.defaultHeaders as Record<string, string>) || {},
  };
}

/**
 * For built-in connectors, overlay the DB-stored URLs and credentials
 * while keeping the code-level behavior (transforms, auth quirks).
 * Returns a wrapper that delegates behavior to the original connector
 * but uses the DB config where values are non-empty.
 */
function mergeDbConfig(connector: Connector, def: any): Connector {
  const base = connector.config;
  const config: ConnectorConfig = {
    ...base,
    displayName: def.displayName || base.displayName,
    specUrl: def.specUrl || base.specUrl,
    baseUrl: def.baseUrl || base.baseUrl,
    authUrl: def.authUrl || base.authUrl,
    tokenUrl: def.tokenUrl || base.tokenUrl,
    scopes: def.scopes?.length ? def.scopes : base.scopes,
    authHeaderStyle: def.authHeaderStyle || base.authHeaderStyle,
    defaultHeaders: {
      ...(base.defaultHeaders || {}),
      ...((def.defaultHeaders as Record<string, string>) || {}),
    },
  };

  return Object.create(connector, {
    config: { value: config, writable: false, enumerable: true },
  }) as Connector;
}

export const registry = new ConnectorRegistry();

export function getConnector(slug: string): Connector | undefined {
  return registry.get(slug);
}

export function listConnectors(): Connector[] {
  return registry.list();
}

export async function hydrateRegistry(db: PrismaClient): Promise<void> {
  await registry.hydrate(db);
}
