import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const connectionString =
  process.env.DATABASE_URL ??
  "postgresql://minirube:minirube@localhost:5432/minirube";

const adapter = new PrismaPg({ connectionString });

export const db = new PrismaClient({ adapter });
