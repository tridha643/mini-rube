import type { PrismaClient } from '@prisma/client';
import { encrypt } from './crypto';

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '';

export interface SeedIntegrationDef {
  slug: string;
  displayName: string;
  specUrl: string;
  baseUrl: string;
  authUrl: string;
  tokenUrl: string;
  scopes: string[];
  defaultHeaders: Record<string, string>;
  authHeaderStyle: 'bearer' | 'raw' | 'basic';
  authType: 'oauth2' | 'api_key' | 'bearer_token';
  clientIdEnv: string;
  clientSecretEnv: string;
  setupMethod: string;
  setupPortalUrl: string;
  setupPortalLabel: string;
  setupSteps: string[];
  setupManifest: Record<string, any>;
}

export const SEED_INTEGRATIONS: SeedIntegrationDef[] = [
  {
    slug: 'github',
    displayName: 'GitHub',
    specUrl: 'https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/ghes-3.12/ghes-3.12.json',
    baseUrl: 'https://api.github.com',
    authUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scopes: ['repo', 'read:org', 'read:user'],
    defaultHeaders: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    authHeaderStyle: 'bearer',
    authType: 'oauth2',
    clientIdEnv: 'GITHUB_CLIENT_ID',
    clientSecretEnv: 'GITHUB_CLIENT_SECRET',
    setupMethod: 'manifest',
    setupPortalUrl: '',
    setupPortalLabel: '',
    setupSteps: ["Click 'Create GitHub App'", 'Name your app and confirm on GitHub', 'Credentials are saved automatically'],
    setupManifest: {
      name: 'mini-rube-github',
      url: '__BASE_URL__',
      callback_urls: ['__BASE_URL__/auth/callback'],
      redirect_url: '__BASE_URL__/api/setup/github/callback',
      public: false,
      default_permissions: { contents: 'read', issues: 'write', pull_requests: 'write', metadata: 'read' },
      default_events: [],
    },
  },
  {
    slug: 'linear',
    displayName: 'Linear',
    specUrl: './specs/linear.json',
    baseUrl: 'https://api.linear.app',
    authUrl: 'https://linear.app/oauth/authorize',
    tokenUrl: 'https://api.linear.app/oauth/token',
    scopes: ['read', 'write', 'issues:create', 'comments:create'],
    defaultHeaders: { 'Content-Type': 'application/json' },
    authHeaderStyle: 'raw',
    authType: 'oauth2',
    clientIdEnv: 'LINEAR_CLIENT_ID',
    clientSecretEnv: 'LINEAR_CLIENT_SECRET',
    setupMethod: 'manual',
    setupPortalUrl: 'https://linear.app/settings/api/applications/new',
    setupPortalLabel: 'Linear API Settings',
    setupSteps: [
      'Create a new OAuth application',
      'Add the redirect URI shown below',
      'Copy the Client ID and Client Secret',
      'Paste them below and save',
    ],
    setupManifest: {},
  },
  {
    slug: 'notion',
    displayName: 'Notion',
    specUrl: './specs/notion.json',
    baseUrl: 'https://api.notion.com',
    authUrl: 'https://api.notion.com/v1/oauth/authorize',
    tokenUrl: 'https://api.notion.com/v1/oauth/token',
    scopes: [],
    defaultHeaders: { 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' },
    authHeaderStyle: 'bearer',
    authType: 'oauth2',
    clientIdEnv: 'NOTION_CLIENT_ID',
    clientSecretEnv: 'NOTION_CLIENT_SECRET',
    setupMethod: 'manual',
    setupPortalUrl: 'https://www.notion.so/my-integrations',
    setupPortalLabel: 'Notion Integrations',
    setupSteps: [
      'Create a new integration',
      "Under 'Distribution', enable public/OAuth",
      'Add the redirect URI shown below',
      'Copy the OAuth Client ID and Client Secret',
      'Paste them below and save',
    ],
    setupManifest: {},
  },
  {
    slug: 'slack',
    displayName: 'Slack',
    specUrl: 'https://raw.githubusercontent.com/slackapi/slack-api-specs/master/web-api/slack_web_openapi_v2.json',
    baseUrl: 'https://slack.com/api',
    authUrl: 'https://slack.com/oauth/v2/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    scopes: ['channels:read', 'chat:write', 'users:read', 'files:read', 'groups:read'],
    defaultHeaders: { 'Content-Type': 'application/json' },
    authHeaderStyle: 'bearer',
    authType: 'oauth2',
    clientIdEnv: 'SLACK_CLIENT_ID',
    clientSecretEnv: 'SLACK_CLIENT_SECRET',
    setupMethod: 'manifest-link',
    setupPortalUrl: '',
    setupPortalLabel: 'Slack App Config',
    setupSteps: [
      'Click the link below to create a Slack app with pre-filled settings',
      'Review the app configuration and click "Create"',
      'Go to OAuth & Permissions, copy the Client ID and Client Secret',
      'Paste them below and save',
    ],
    setupManifest: {
      display_information: { name: 'mini-rube', description: 'Mini-Rube integration hub' },
      oauth_config: {
        redirect_urls: ['__BASE_URL__/auth/callback'],
        scopes: { bot: ['channels:read', 'chat:write', 'users:read', 'files:read', 'groups:read'] },
      },
      features: { bot_user: { display_name: 'mini-rube', always_online: false } },
    },
  },
];

function encryptIfPresent(value: string): { enc: string; iv: string } {
  if (!value || !ENCRYPTION_KEY) return { enc: '', iv: '' };
  const { encrypted, iv } = encrypt(value, ENCRYPTION_KEY);
  return { enc: encrypted, iv };
}

/** Upsert all built-in integration definitions (same as `bun run db:seed`). */
export async function upsertIntegrationDefinitions(db: PrismaClient): Promise<void> {
  for (const def of SEED_INTEGRATIONS) {
    const clientId = process.env[def.clientIdEnv] || '';
    const clientSecret = process.env[def.clientSecretEnv] || '';
    const cid = encryptIfPresent(clientId);
    const cs = encryptIfPresent(clientSecret);

    await db.integrationDefinition.upsert({
      where: { slug: def.slug },
      create: {
        slug: def.slug,
        displayName: def.displayName,
        specUrl: def.specUrl,
        baseUrl: def.baseUrl,
        authUrl: def.authUrl,
        tokenUrl: def.tokenUrl,
        scopes: def.scopes,
        defaultHeaders: def.defaultHeaders,
        authHeaderStyle: def.authHeaderStyle,
        authType: def.authType,
        clientIdEnc: cid.enc,
        clientIdIv: cid.iv,
        clientSecretEnc: cs.enc,
        clientSecretIv: cs.iv,
        enabled: true,
        setupMethod: def.setupMethod,
        setupPortalUrl: def.setupPortalUrl,
        setupPortalLabel: def.setupPortalLabel,
        setupSteps: def.setupSteps,
        setupManifest: def.setupManifest,
      },
      update: {
        displayName: def.displayName,
        specUrl: def.specUrl,
        baseUrl: def.baseUrl,
        authUrl: def.authUrl,
        tokenUrl: def.tokenUrl,
        scopes: def.scopes,
        defaultHeaders: def.defaultHeaders,
        authHeaderStyle: def.authHeaderStyle,
        authType: def.authType,
        clientIdEnc: cid.enc,
        clientIdIv: cid.iv,
        clientSecretEnc: cs.enc,
        clientSecretIv: cs.iv,
        setupMethod: def.setupMethod,
        setupPortalUrl: def.setupPortalUrl,
        setupPortalLabel: def.setupPortalLabel,
        setupSteps: def.setupSteps,
        setupManifest: def.setupManifest,
      },
    });
  }
}

/**
 * If the DB has no integration definitions (fresh migrate without seed),
 * insert defaults so the dashboard is usable.
 */
export async function ensureIntegrationDefinitionsIfEmpty(db: PrismaClient): Promise<boolean> {
  const n = await db.integrationDefinition.count();
  if (n > 0) return false;
  await upsertIntegrationDefinitions(db);
  return true;
}
