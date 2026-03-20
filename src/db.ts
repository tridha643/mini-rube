import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const connectionString =
  process.env.DATABASE_URL ??
  "postgresql://minirube:minirube@localhost:5432/minirube";

const adapter = new PrismaPg(
  {
    connectionString,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  },
  {
    onPoolError: (err) => console.error("[db] Pool error:", err.message),
    onConnectionError: (err) => console.error("[db] Connection error:", err.message),
  },
);

export const db = new PrismaClient({ adapter });
