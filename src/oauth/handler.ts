import { sign, verify } from '../session';
import { encrypt } from '../crypto';
import { connectService } from '../services/connect';
import { resolveIntegration } from '../services/catalog';
import { getConnector } from '../connectors';
import type { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const CALLBACK_URL = `${BASE_URL}/auth/callback`;

function parseCookies(header: string | null): Record<string, string> {
  if (!header) return {};
  return Object.fromEntries(
    header.split('; ').map((c) => {
      const idx = c.indexOf('=');
      return [c.slice(0, idx).trim(), c.slice(idx + 1).trim()];
    })
  );
}

export async function handleAuthRedirect(service: string, req: Request, db: PrismaClient): Promise<Response> {
  const integration = await resolveIntegration(db, service);
  if (!integration) return new Response('Unknown or disabled integration', { status: 400 });

  const connector = getConnector(service);

  const csrf = crypto.randomUUID();
  const statePayload = { csrf, service, exp: Math.floor(Date.now() / 1000) + 300 };
  const stateCookie = sign(statePayload);

  let params = new URLSearchParams({
    client_id: integration.clientId,
    redirect_uri: CALLBACK_URL,
    scope: integration.scopes.join(' '),
    state: Buffer.from(JSON.stringify({ csrf, service })).toString('base64'),
    response_type: 'code',
  });

  if (connector) {
    params = connector.buildAuthParams(params);
  }

  const cookieOpts = `; HttpOnly; SameSite=Lax; Path=/; Max-Age=300${
    BASE_URL.startsWith('https') ? '; Secure' : ''
  }`;

  return new Response(null, {
    status: 302,
    headers: {
      Location: `${integration.authUrl}?${params}`,
      'Set-Cookie': `oauth_state=${stateCookie}${cookieOpts}`,
    },
  });
}

export async function handleAuthCallback(
  req: Request,
  db: PrismaClient
): Promise<Response> {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const stateParam = url.searchParams.get('state');

  if (!code || !stateParam) {
    return new Response('Missing code or state', { status: 400 });
  }

  const cookies = parseCookies(req.headers.get('cookie'));
  const stateCookieValue = verify(cookies['oauth_state'] || '');
  if (!stateCookieValue) {
    return new Response('Invalid or expired OAuth state', { status: 403 });
  }

  let stateData: { csrf: string; service: string };
  try {
    stateData = JSON.parse(Buffer.from(stateParam, 'base64').toString());
  } catch {
    return new Response('Malformed state param', { status: 400 });
  }

  if (stateData.csrf !== stateCookieValue.csrf || stateData.service !== stateCookieValue.service) {
    return new Response('State mismatch', { status: 403 });
  }

  const service = stateData.service;
  const integration = await resolveIntegration(db, service);
  if (!integration) return new Response('Unknown or disabled integration', { status: 400 });

  const connector = getConnector(service);

  let accessToken: string;
  try {
    if (connector) {
      const result = await connector.exchangeToken(
        code,
        integration.clientId,
        integration.clientSecret,
        CALLBACK_URL,
      );
      accessToken = result.accessToken;
    } else {
      const tokenRes = await fetch(integration.tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          code,
          client_id: integration.clientId,
          client_secret: integration.clientSecret,
          redirect_uri: CALLBACK_URL,
          grant_type: 'authorization_code',
        }),
      });
      const tokenData = await tokenRes.json() as any;
      accessToken = tokenData.access_token;
      if (!accessToken) throw new Error(`No access_token: ${JSON.stringify(tokenData)}`);
    }
  } catch (err) {
    console.error('[OAuth] Token exchange failed:', err);
    return new Response('Token exchange failed', { status: 500 });
  }

  const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '';
  const integrationDef = await db.integrationDefinition.findUnique({ where: { slug: service } });
  const { encrypted, iv } = encrypt(accessToken, ENCRYPTION_KEY);

  await db.connectedService.upsert({
    where: { userId_service: { userId: 'owner', service } },
    create: {
      userId: 'owner',
      service,
      integrationId: integrationDef?.id,
      specUrl: integration.specUrl,
      baseUrl: integration.baseUrl,
      apiKeyEncrypted: encrypted,
      apiKeyIv: iv,
      toolCount: 0,
      status: 'ACTIVE',
      indexingStatus: 'PENDING',
    },
    update: {
      apiKeyEncrypted: encrypted,
      apiKeyIv: iv,
      toolCount: 0,
      status: 'ACTIVE',
      indexingStatus: 'PENDING',
    },
  });

  connectService(db, 'owner', service, accessToken).catch((err) => {
    console.error('[OAuth] Background connectService failed:', err);
  });

  return new Response(null, {
    status: 302,
    headers: {
      Location: `/?connected=${encodeURIComponent(service)}`,
      'Set-Cookie': 'oauth_state=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
    },
  });
}
