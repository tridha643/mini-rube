# mini-rube

An MCP (Model Context Protocol) server with a small web dashboard. It loads OpenAPI-derived tool specs, connects SaaS accounts via OAuth or API keys, indexes tools for search, and exposes them over MCP (HTTP or stdio).

## Requirements

- [Bun](https://bun.sh) 1.x
- PostgreSQL 14+

## Quick setup

### 1. Clone and install

```bash
git clone https://github.com/tridha643/mini-rube.git
cd mini-rube
bun install
```

### 2. PostgreSQL

Create a database (example user/db `minirube`), or run Postgres locally with Docker:

```bash
docker run -d --name minirube-pg \
  -e POSTGRES_USER=minirube \
  -e POSTGRES_PASSWORD=minirube \
  -e POSTGRES_DB=minirube \
  -p 5432:5432 \
  postgres:16
```

### 3. Environment

Create a `.env` file in the project root. It is gitignored; do not commit secrets.

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | PostgreSQL connection string |
| `ENCRYPTION_KEY` | 64-character hex key for encrypting tokens at rest (`openssl rand -hex 32`) |
| `SESSION_SECRET` | Secret for signing session cookies |
| `MINI_RUBE_KEY` | Shared secret the MCP client / dashboard uses to authenticate |
| `BASE_URL` | Public URL of this app (e.g. `http://localhost:3000`) — used in OAuth redirects |
| `PORT` | HTTP port (default `3000`) |

Example:

```bash
DATABASE_URL="postgresql://minirube:minirube@localhost:5432/minirube"
ENCRYPTION_KEY="$(openssl rand -hex 32)"
SESSION_SECRET="$(openssl rand -hex 32)"
MINI_RUBE_KEY="your-long-random-key"
BASE_URL="http://localhost:3000"
PORT="3000"
```

### 4. Database schema and seed

```bash
bunx prisma migrate dev
bunx prisma generate
bun run db:seed
```

(`migrate dev` applies migrations and is suitable for local development; use `bunx prisma migrate deploy` in production.)

### 5. Run the server

```bash
bun run dev
```

Open the dashboard at `BASE_URL` (e.g. http://localhost:3000). Use `MINI_RUBE_KEY` where the UI or MCP client asks for authentication.

### MCP over stdio

```bash
bun run stdio
```

## OAuth integrations (optional)

To connect GitHub, Linear, Notion, Slack, and similar providers, register OAuth apps with each vendor and add the client ID/secret where the dashboard or seed data expects them (integration definitions are seeded from `src/integration-definitions-seed.ts`).

Use this redirect URL when configuring OAuth clients:

- **`{BASE_URL}/auth/callback`** (replace with your real `BASE_URL`)

GitHub GitHub App / manifest flows may also reference paths under `/api/setup/github/` — follow the in-app setup hints after `BASE_URL` matches your deployment.

## Scripts

| Script | Command |
|--------|---------|
| Dev server (hot reload) | `bun run dev` |
| MCP stdio transport | `bun run stdio` |
| Prisma migrate | `bun run db:migrate` |
| Prisma Studio | `bun run db:studio` |
| Seed database | `bun run db:seed` |
| Build dashboard static assets | `bun run build:dashboard` |

## License

See repository files for license terms if present.
