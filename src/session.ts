import { createHmac, timingSafeEqual } from 'node:crypto';

const SECRET = process.env.SESSION_SECRET || process.env.MINI_RUBE_KEY || 'dev-secret';

function base64url(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input) : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

export function sign(payload: object): string {
  const data = base64url(JSON.stringify(payload));
  const sig = base64url(createHmac('sha256', SECRET).update(data).digest());
  return `${data}.${sig}`;
}

export function verify(cookie: string): Record<string, any> | null {
  if (!cookie) return null;
  const dot = cookie.lastIndexOf('.');
  if (dot === -1) return null;
  const data = cookie.slice(0, dot);
  const sig = cookie.slice(dot + 1);
  const expected = base64url(createHmac('sha256', SECRET).update(data).digest());
  try {
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  } catch {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64').toString());
    if (payload.exp && Math.floor(Date.now() / 1000) > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function createSessionCookie(userId: string): string {
  const now = Math.floor(Date.now() / 1000);
  return sign({ userId, iat: now, exp: now + 86400 });
}

export function parseCookies(header: string | null): Record<string, string> {
  if (!header) return {};
  return Object.fromEntries(
    header.split('; ').map((c) => {
      const idx = c.indexOf('=');
      return [c.slice(0, idx).trim(), c.slice(idx + 1).trim()];
    })
  );
}

type AuthHandler = (req: Request, userId: string) => Response | Promise<Response>;

export function requireAuth(handler: AuthHandler): (req: Request) => Response | Promise<Response> {
  return (req: Request) => {
    const cookies = parseCookies(req.headers.get('cookie'));
    const session = verify(cookies['session'] || '');
    if (!session?.userId) {
      const path = new URL(req.url).pathname;
      // API clients use fetch(); a 302 to /login returns HTML and breaks res.json().
      if (path.startsWith('/api/')) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
      }
      return new Response(null, { status: 302, headers: { Location: '/login' } });
    }
    return handler(req, session.userId as string);
  };
}
