// Prisma client singleton.
//
// Prisma 7 requires a driver adapter — `new PrismaClient()` with no adapter throws.
// The generated client lives in lib/generated/prisma (see schema.prisma), not in
// node_modules, so the import path is relative rather than "@prisma/client".
//
// The globalThis guard stops Next's dev hot-reload from opening a new pool on every
// edit until Postgres refuses connections.

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

const createPrismaClient = () =>
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof createPrismaClient> | undefined;
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export default prisma;
