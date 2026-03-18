import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { requireAuth, createSessionCookie } from './session';
import { searchTools, syncToolsToIndex, getIndexStats } from './search';
import { connectService, revokeService, refreshTools } from './services/connect';
import { resolveIntegration } from './services/catalog';
import { encrypt, decrypt } from './crypto';
import { handleAuthRedirect, handleAuthCallback } from './oauth/handler';
import { getConnector, hydrateRegistry, type ToolRef } from './connectors';
import { db } from './db';
import dashboard from '../dashboard/index.html';
import loginPage from '../dashboard/login.html';
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const PORT = Number(process.env.PORT) || 3000;
const MINI_RUBE_KEY = process.env.MINI_RUBE_KEY || '';
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '';

// ─── Fallback request builder for services without a connector ──────────

import type { TransformedRequest } from './connectors';
import { buildAuthHeader } from './services/catalog';

function fallbackTransformRequest(
  tool: ToolRef,
  flatParams: Record<string, any>,
  token: string,
  integration: { baseUrl: string; defaultHeaders: Record<string, string>; authHeaderStyle: string },
): TransformedRequest {
  const mapper = tool.mapper || [];
  let path = tool.pathTemplate;
  const query = new URLSearchParams();
  let bodyObj: Record<string, any> | undefined;

  for (const m of mapper) {
    const value = flatParams[m.inputKey];
    if (value === undefined) continue;
    switch (m.type) {
      case 'path':
        path = path.replace(`{${m.key}}`, encodeURIComponent(String(value)));
        break;
      case 'query':
        query.set(m.key, String(value));
        break;
      case 'body':
      case 'formData':
        if (!bodyObj) bodyObj = {};
        bodyObj[m.key] = value;
        break;
    }
  }

  if (!bodyObj && mapper.length === 0 && Object.keys(flatParams).length > 0) {
    const isRead = ['GET', 'HEAD', 'DELETE'].includes(tool.method.toUpperCase());
    if (isRead) {
      for (const [k, v] of Object.entries(flatParams)) {
        if (v !== undefined) query.set(k, String(v));
      }
    } else {
      bodyObj = flatParams;
    }
  }

  const queryStr = query.toString();
  const url = `${integration.baseUrl}${path}${queryStr ? '?' + queryStr : ''}`;
  const body = bodyObj ? JSON.stringify(bodyObj) : undefined;

  return {
    url,
    method: tool.method.toUpperCase(),
    headers: {
      ...(integration.defaultHeaders || {}),
      ...buildAuthHeader(integration.authHeaderStyle, token),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body,
  };
}

// ─── Schema introspection & param flattening ────────────────────────────

interface ParamInfo {
  name: string;
  type: string;
  description: string;
}

interface FlattenedParams {
  required: ParamInfo[];
  optional: ParamInfo[];
  isGraphQL: boolean;
}

function flattenUserParams(schema: any): FlattenedParams {
  if (!schema?.properties) return { required: [], optional: [], isGraphQL: false };

  const rbProps = schema.properties.requestBody?.properties;

  if (rbProps?.query?.default && rbProps?.variables) {
    const vars = rbProps.variables;
    const reqSet = new Set<string>(vars.required || []);
    const required: ParamInfo[] = [];
    const optional: ParamInfo[] = [];
    for (const [name, prop] of Object.entries(vars.properties || {}) as [string, any][]) {
      const info: ParamInfo = { name, type: prop?.type || 'any', description: prop?.description || '' };
      if (reqSet.has(name)) required.push(info);
      else optional.push(info);
    }
    return { required, optional, isGraphQL: true };
  }

  if (rbProps) {
    const rbSchema = schema.properties.requestBody;
    const reqSet = new Set<string>(rbSchema?.required || []);
    const required: ParamInfo[] = [];
    const optional: ParamInfo[] = [];
    for (const [name, prop] of Object.entries(rbProps) as [string, any][]) {
      const info: ParamInfo = { name, type: prop?.type || 'any', description: prop?.description || '' };
      if (reqSet.has(name)) required.push(info);
      else optional.push(info);
    }
    return { required, optional, isGraphQL: false };
  }

  const reqSet = new Set<string>(schema.required || []);
  const required: ParamInfo[] = [];
  const optional: ParamInfo[] = [];
  for (const [name, prop] of Object.entries(schema.properties) as [string, any][]) {
    const info: ParamInfo = { name, type: prop?.type || 'any', description: prop?.description || '' };
    if (reqSet.has(name)) required.push(info);
    else optional.push(info);
  }
  return { required, optional, isGraphQL: false };
}

function formatFlatParams(flat: FlattenedParams): string {
  const lines: string[] = [];
  if (flat.required.length > 0) {
    lines.push(`  Required: ${flat.required.map((p) => `${p.name} (${p.type})${p.description ? ' - ' + p.description : ''}`).join(', ')}`);
  }
  if (flat.optional.length > 0) {
    lines.push(`  Optional: ${flat.optional.map((p) => `${p.name} (${p.type})${p.description ? ' - ' + p.description : ''}`).join(', ')}`);
  }
  if (flat.required.length === 0 && flat.optional.length === 0) {
    lines.push('  Params: none (call with empty params)');
  }
  return lines.join('\n');
}

// ─── Service-specific error hints ──────────────────────────────────────

const SERVICE_ERROR_HINTS: Record<string, Record<number, string>> = {
  github: {
    403: 'Ensure the GitHub App is installed on the target repository with write permissions. Visit the dashboard to install the app on additional repos.',
    401: 'The GitHub token may have expired. Try reconnecting the service from the dashboard.',
  },
  linear: {
    401: 'The Linear token may have expired. Reconnect Linear from the dashboard.',
  },
  notion: {
    401: 'The Notion token may have expired. Reconnect Notion from the dashboard.',
    403: 'The Notion integration may not have access to the target page. Share the page with the integration.',
  },
  slack: {
    401: 'The Slack token may have expired. Reconnect Slack from the dashboard.',
    403: 'The Slack bot may lack the required scope or channel access. Check bot permissions and invite it to the channel.',
  },
};

// ─── MCP Server ────────────────────────────────────────────────────────

const mcpServer = new McpServer({ name: 'mini-rube', version: '1.0.0' });

mcpServer.tool(
  'search_tools',
  'Search connected tools by natural language intent. Returns tool IDs, descriptions, and parameter schemas so you can call execute_tool with the correct params.',
  { intent: z.string().describe('What you want to do, e.g. "create a github issue"') },
  async ({ intent }) => {
    const results = await searchTools(db, intent, 'owner');
    if (results.length === 0) {
      return { content: [{ type: 'text', text: 'No tools found. Connect a service first.' }] };
    }

    const toolIds = results.map((t) => t.toolId);
    const dbTools = await db.serviceTool.findMany({
      where: { toolId: { in: toolIds } },
      include: { service: true },
    });
    const schemaMap = new Map(dbTools.map((t) => [t.toolId, t.inputSchema]));

    const text = results
      .map((t) => {
        const schema = schemaMap.get(t.toolId);
        const flat = flattenUserParams(schema);
        return [
          `• ${t.toolId}`,
          `  ${t.description}`,
          `  Service: ${t.service}`,
          formatFlatParams(flat),
        ].join('\n');
      })
      .join('\n\n');
    return { content: [{ type: 'text', text }] };
  }
);

mcpServer.tool(
  'execute_tool',
  'Execute a connected tool by toolId with parameters. Pass the flat user-facing params shown by search_tools (e.g. { title, teamId }). Omit params or pass {} to use defaults.',
  {
    toolId: z.string().describe('Tool ID from search_tools, e.g. linear__graphql_createIssue'),
    params: z.record(z.string(), z.any()).optional().default({}).describe('Flat user-facing params as shown by search_tools (e.g. { title: "...", teamId: "..." })'),
  },
  async ({ toolId, params }) => {
    const tool = await db.serviceTool.findFirst({
      where: { toolId },
      include: { service: true },
    });
    if (!tool) return { content: [{ type: 'text', text: `Tool not found: ${toolId}` }] };

    const serviceName = tool.service.service;
    const connector = getConnector(serviceName);
    const integration = await resolveIntegration(db, serviceName);
    if (!integration) return { content: [{ type: 'text', text: `Unknown or disabled integration: ${serviceName}` }] };

    const accessToken = decrypt(tool.service.apiKeyEncrypted, tool.service.apiKeyIv, ENCRYPTION_KEY);

    const metadata = (tool.metadata as any) || {};
    const toolRef: ToolRef = {
      method: tool.method,
      pathTemplate: tool.pathTemplate,
      inputSchema: tool.inputSchema,
      mapper: (tool.mapper as any) || [],
      metadata,
    };

    const effectiveParams = { ...(params || {}) };
    if (metadata.isGraphQL && metadata.defaultQuery && !effectiveParams.query) {
      effectiveParams.query = metadata.defaultQuery;
    }

    const req = connector
      ? connector.transformRequest(toolRef, effectiveParams, accessToken)
      : fallbackTransformRequest(toolRef, effectiveParams, accessToken, integration);

    const { url, method, headers, body } = req;

    const start = Date.now();
    let statusCode = 0;
    let responseText = '';
    try {
      const res = await fetch(url, { method, headers, body });
      statusCode = res.status;
      responseText = connector?.transformResponse
        ? JSON.stringify(await connector.transformResponse(res))
        : await res.text();
    } catch (err: any) {
      await db.toolExecutionLog.create({
        data: { userId: 'owner', toolId, service: serviceName, statusCode: 0, responseMs: Date.now() - start, error: String(err) },
      });
      return { content: [{ type: 'text', text: `Request failed: ${err.message}` }] };
    }

    await db.toolExecutionLog.create({
      data: {
        userId: 'owner',
        toolId,
        service: serviceName,
        statusCode,
        responseMs: Date.now() - start,
        ...(statusCode >= 400 && { error: responseText.slice(0, 500) }),
      },
    });

    if (statusCode >= 400) {
      let errMsg = responseText;
      try {
        const parsed = JSON.parse(responseText);
        const msg = parsed?.errors?.[0]?.message ?? parsed?.message ?? parsed?.error;
        if (msg) errMsg = typeof msg === 'string' ? msg : JSON.stringify(msg);
      } catch {
        /* ignore */
      }
      const hint = SERVICE_ERROR_HINTS[serviceName]?.[statusCode];
      if (hint) errMsg += `\n\nHint: ${hint}`;
      return { content: [{ type: 'text', text: `API error (${statusCode}): ${errMsg}` }] };
    }

    return { content: [{ type: 'text', text: responseText }] };
  }
);

mcpServer.tool(
  'list_connected',
  'List all connected services and their status',
  async () => {
    const services = await db.connectedService.findMany({
      where: { userId: 'owner', status: 'ACTIVE' },
    });
    if (services.length === 0) {
      return { content: [{ type: 'text', text: 'No services connected yet. Connect services via the dashboard.' }] };
    }
    const text = services
      .map((s) => `• ${s.service}: ${s.toolCount} tools [${s.indexingStatus}]`)
      .join('\n');
    return { content: [{ type: 'text', text }] };
  }
);

// ─── HTTP Handlers ────────────────────────────────────────────────────

const COOKIE_OPTS = `; HttpOnly; SameSite=Lax; Path=/${
  BASE_URL.startsWith('https') ? '; Secure' : ''
}`;

async function handleLogin(req: Request): Promise<Response> {
  const body = await req.json().catch(() => ({})) as any;
  if (body.key !== MINI_RUBE_KEY) {
    return Response.json({ error: 'Invalid key' }, { status: 401 });
  }
  const cookie = createSessionCookie('owner');
  return Response.json({ ok: true }, {
    headers: { 'Set-Cookie': `session=${cookie}${COOKIE_OPTS}; Max-Age=86400` },
  });
}

async function listServices(_req: Request, userId: string): Promise<Response> {
  const services = await db.connectedService.findMany({ where: { userId } });
  return Response.json(services);
}

async function getLogs(_req: Request, userId: string): Promise<Response> {
  const logs = await db.toolExecutionLog.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  return Response.json(logs);
}

async function handleRevoke(req: Request, userId: string): Promise<Response> {
  const body = await req.json().catch(() => ({})) as any;
  if (!body.service) return Response.json({ error: 'service required' }, { status: 400 });
  await revokeService(db, userId, body.service);
  return Response.json({ ok: true });
}

async function handleManualConnect(req: Request, userId: string): Promise<Response> {
  const body = await req.json().catch(() => ({})) as any;
  if (!body.service || !body.token)
    return Response.json({ error: 'service and token required' }, { status: 400 });
  await connectService(db, userId, body.service, body.token);
  return Response.json({ ok: true });
}

async function handleRefreshTools(req: Request, userId: string): Promise<Response> {
  const body = await req.json().catch(() => ({})) as any;
  if (!body.service) return Response.json({ error: 'service required' }, { status: 400 });
  await refreshTools(db, userId, body.service);
  return Response.json({ ok: true });
}

// ─── Integration catalog handlers ─────────────────────────────────────

async function handleListIntegrations(_req: Request, _userId: string): Promise<Response> {
  const defs = await db.integrationDefinition.findMany({ orderBy: { displayName: 'asc' } });
  const safe = defs.map((d) => ({
    id: d.id,
    slug: d.slug,
    displayName: d.displayName,
    specUrl: d.specUrl,
    baseUrl: d.baseUrl,
    authUrl: d.authUrl,
    tokenUrl: d.tokenUrl,
    scopes: d.scopes,
    defaultHeaders: d.defaultHeaders,
    authHeaderStyle: d.authHeaderStyle,
    authType: d.authType,
    enabled: d.enabled,
    hasCredentials: !!(d.clientIdEnc && d.clientSecretEnc),
    hasConnector: !!getConnector(d.slug),
    setupMethod: d.setupMethod,
    setupPortalUrl: d.setupPortalUrl,
    setupPortalLabel: d.setupPortalLabel,
    setupSteps: d.setupSteps,
    setupManifest: d.setupManifest,
    createdAt: d.createdAt,
  }));
  return Response.json(safe);
}

async function handleCreateIntegration(req: Request, _userId: string): Promise<Response> {
  const body = await req.json().catch(() => ({})) as any;
  if (!body.slug || !body.displayName || !body.specUrl || !body.baseUrl || !body.authUrl || !body.tokenUrl) {
    return Response.json({ error: 'slug, displayName, specUrl, baseUrl, authUrl, tokenUrl required' }, { status: 400 });
  }

  const clientIdCred = body.clientId ? encrypt(body.clientId, ENCRYPTION_KEY) : null;
  const clientSecretCred = body.clientSecret ? encrypt(body.clientSecret, ENCRYPTION_KEY) : null;

  const created = await db.integrationDefinition.create({
    data: {
      slug: body.slug,
      displayName: body.displayName,
      specUrl: body.specUrl,
      baseUrl: body.baseUrl,
      authUrl: body.authUrl,
      tokenUrl: body.tokenUrl,
      scopes: body.scopes || [],
      defaultHeaders: body.defaultHeaders || {},
      authHeaderStyle: body.authHeaderStyle || 'bearer',
      authType: body.authType || 'oauth2',
      clientIdEnc: clientIdCred?.encrypted || '',
      clientIdIv: clientIdCred?.iv || '',
      clientSecretEnc: clientSecretCred?.encrypted || '',
      clientSecretIv: clientSecretCred?.iv || '',
      enabled: body.enabled ?? true,
      setupMethod: body.setupMethod || '',
      setupPortalUrl: body.setupPortalUrl || '',
      setupPortalLabel: body.setupPortalLabel || '',
      setupSteps: body.setupSteps || [],
      setupManifest: body.setupManifest || {},
    },
  });

  await hydrateRegistry(db);

  return Response.json({ ok: true, id: created.id, slug: created.slug }, { status: 201 });
}

async function handleUpdateIntegration(req: Request, _userId: string): Promise<Response> {
  const url = new URL(req.url);
  const slug = url.pathname.split('/').pop() || '';
  const body = await req.json().catch(() => ({})) as any;

  const existing = await db.integrationDefinition.findUnique({ where: { slug } });
  if (!existing) return Response.json({ error: 'not found' }, { status: 404 });

  const data: any = {};
  if (body.displayName !== undefined) data.displayName = body.displayName;
  if (body.specUrl !== undefined) data.specUrl = body.specUrl;
  if (body.baseUrl !== undefined) data.baseUrl = body.baseUrl;
  if (body.authUrl !== undefined) data.authUrl = body.authUrl;
  if (body.tokenUrl !== undefined) data.tokenUrl = body.tokenUrl;
  if (body.scopes !== undefined) data.scopes = body.scopes;
  if (body.defaultHeaders !== undefined) data.defaultHeaders = body.defaultHeaders;
  if (body.authHeaderStyle !== undefined) data.authHeaderStyle = body.authHeaderStyle;
  if (body.authType !== undefined) data.authType = body.authType;
  if (body.enabled !== undefined) data.enabled = body.enabled;
  if (body.clientId !== undefined) {
    const cred = encrypt(body.clientId, ENCRYPTION_KEY);
    data.clientIdEnc = cred.encrypted;
    data.clientIdIv = cred.iv;
  }
  if (body.clientSecret !== undefined) {
    const cred = encrypt(body.clientSecret, ENCRYPTION_KEY);
    data.clientSecretEnc = cred.encrypted;
    data.clientSecretIv = cred.iv;
  }
  if (body.setupMethod !== undefined) data.setupMethod = body.setupMethod;
  if (body.setupPortalUrl !== undefined) data.setupPortalUrl = body.setupPortalUrl;
  if (body.setupPortalLabel !== undefined) data.setupPortalLabel = body.setupPortalLabel;
  if (body.setupSteps !== undefined) data.setupSteps = body.setupSteps;
  if (body.setupManifest !== undefined) data.setupManifest = body.setupManifest;

  await db.integrationDefinition.update({ where: { slug }, data });
  await hydrateRegistry(db);

  return Response.json({ ok: true });
}

// ─── Setup wizard handlers ────────────────────────────────────────────

async function handleSetupGuides(_req: Request, _userId: string): Promise<Response> {
  const defs = await db.integrationDefinition.findMany({
    where: { setupMethod: { not: '' } },
    orderBy: { displayName: 'asc' },
  });
  const guides = defs.map((d) => ({
    slug: d.slug,
    displayName: d.displayName,
    setupMethod: d.setupMethod,
    setupPortalUrl: d.setupPortalUrl,
    setupPortalLabel: d.setupPortalLabel,
    setupSteps: d.setupSteps,
    setupManifest: d.setupManifest,
    hasCredentials: !!(d.clientIdEnc && d.clientSecretEnc),
  }));
  return Response.json({ guides, redirectUri: `${BASE_URL}/auth/callback` });
}

async function handleGitHubManifestInit(_req: Request, _userId: string): Promise<Response> {
  const def = await db.integrationDefinition.findUnique({ where: { slug: 'github' } });
  if (!def) return Response.json({ error: 'GitHub integration not found' }, { status: 404 });

  const stored = (def.setupManifest as any) || {};
  const manifest = {
    ...stored,
    url: (stored.url || '__BASE_URL__').replace('__BASE_URL__', BASE_URL),
    redirect_url: (stored.redirect_url || '__BASE_URL__/api/setup/github/callback').replace('__BASE_URL__', BASE_URL),
    callback_urls: (stored.callback_urls || ['__BASE_URL__/auth/callback']).map((u: string) =>
      u.replace('__BASE_URL__', BASE_URL),
    ),
  };
  return Response.json({
    manifestUrl: 'https://github.com/settings/apps/new',
    manifest,
  });
}

async function handleGitHubManifestCallback(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  if (!code) return Response.redirect(`${BASE_URL}/?setup=github&status=error&reason=no_code`, 302);

  try {
    const res = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
      method: 'POST',
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) {
      const text = await res.text();
      console.error('[setup] GitHub manifest exchange failed:', res.status, text);
      return Response.redirect(`${BASE_URL}/?setup=github&status=error&reason=exchange_failed`, 302);
    }

    const data = (await res.json()) as {
      id: number;
      slug: string;
      client_id: string;
      client_secret: string;
      pem: string;
      webhook_secret: string;
    };

    const cidCred = encrypt(data.client_id, ENCRYPTION_KEY);
    const csCred = encrypt(data.client_secret, ENCRYPTION_KEY);

    const existing = await db.integrationDefinition.findUnique({ where: { slug: 'github' } });
    const existingManifest = (existing?.setupManifest as Record<string, any>) || {};

    await db.integrationDefinition.update({
      where: { slug: 'github' },
      data: {
        clientIdEnc: cidCred.encrypted,
        clientIdIv: cidCred.iv,
        clientSecretEnc: csCred.encrypted,
        clientSecretIv: csCred.iv,
        setupManifest: { ...existingManifest, appSlug: data.slug },
      },
    });

    await hydrateRegistry(db);
    return Response.redirect(`${BASE_URL}/?setup=github&status=success`, 302);
  } catch (err: any) {
    console.error('[setup] GitHub manifest callback error:', err);
    return Response.redirect(`${BASE_URL}/?setup=github&status=error&reason=server_error`, 302);
  }
}

// ─── Consolidated dashboard endpoint (1 request instead of 4) ────────

async function handleDashboard(_req: Request, userId: string): Promise<Response> {
  const [defs, services, logs] = await Promise.all([
    db.integrationDefinition.findMany({ orderBy: { displayName: 'asc' } }),
    db.connectedService.findMany({ where: { userId } }),
    db.toolExecutionLog.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ]);

  const integrations = defs.map((d) => ({
    id: d.id,
    slug: d.slug,
    displayName: d.displayName,
    specUrl: d.specUrl,
    baseUrl: d.baseUrl,
    authUrl: d.authUrl,
    tokenUrl: d.tokenUrl,
    scopes: d.scopes,
    defaultHeaders: d.defaultHeaders,
    authHeaderStyle: d.authHeaderStyle,
    authType: d.authType,
    enabled: d.enabled,
    hasCredentials: !!(d.clientIdEnc && d.clientSecretEnc),
    hasConnector: !!getConnector(d.slug),
    setupMethod: d.setupMethod,
    setupPortalUrl: d.setupPortalUrl,
    setupPortalLabel: d.setupPortalLabel,
    setupSteps: d.setupSteps,
    setupManifest: d.setupManifest,
    createdAt: d.createdAt,
  }));

  return Response.json({ userId, integrations, services, logs });
}

// ─── Bun.serve() ─────────────────────────────────────────────────────────

function startHttpServer() {
  Bun.serve({
    port: PORT,
    idleTimeout: 120,
    routes: {
      '/': dashboard,
      '/login': loginPage,
      '/api/login': { POST: handleLogin },
      '/api/me': { GET: requireAuth(async (_req, userId) => Response.json({ userId })) },
      '/api/dashboard': { GET: requireAuth(handleDashboard) },
      '/auth/:service': {
        GET: (req) => {
          const service = new URL(req.url).pathname.split('/').pop() || '';
          return handleAuthRedirect(service, req, db);
        },
      },
      '/auth/callback': { GET: (req) => handleAuthCallback(req, db) },
      '/api/services': { GET: requireAuth(listServices) },
      '/api/search-stats': { GET: requireAuth(async () => Response.json(getIndexStats())) },
      '/api/search': {
        POST: requireAuth(async (req, userId) => {
          const body = await req.json().catch(() => ({})) as any;
          if (!body.intent) return Response.json({ error: 'intent required' }, { status: 400 });
          const results = await searchTools(db, body.intent, userId);
          return Response.json(results);
        }),
      },
      '/api/logs': { GET: requireAuth(getLogs) },
      '/api/revoke': { POST: requireAuth(handleRevoke) },
      '/api/connect': { POST: requireAuth(handleManualConnect) },
      '/api/refresh-tools': { POST: requireAuth(handleRefreshTools) },
      '/api/integrations': {
        GET: requireAuth(handleListIntegrations),
        POST: requireAuth(handleCreateIntegration),
      },
      '/api/setup/guides': { GET: requireAuth(handleSetupGuides) },
      '/api/setup/github/manifest': { POST: requireAuth(handleGitHubManifestInit) },
      '/api/setup/github/callback': { GET: handleGitHubManifestCallback },
    },
    async fetch(req) {
      const url = new URL(req.url);
      if (req.method === 'PATCH' && url.pathname.startsWith('/api/integrations/')) {
        return requireAuth(handleUpdateIntegration)(req);
      }
      return new Response('Not found', { status: 404 });
    },
    development: {
      hmr: true,
      console: true,
    },
  });
  console.log(`[mini-rube] HTTP server running on http://localhost:${PORT}`);
}

// ─── Entry point ──────────────────────────────────────────────────────────

await hydrateRegistry(db);

syncToolsToIndex(db, 'owner')
  .then((n) => console.log(`[mini-rube] Orama index ready: ${n} tools`))
  .catch((err) => console.error('[mini-rube] Orama sync failed:', err));

if (process.argv.includes('--stdio')) {
  console.error('[mini-rube] Starting MCP stdio server...');
  process.stdin.resume();
  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);
  process.stdin.on('close', () => process.exit(0));
} else {
  startHttpServer();
}
