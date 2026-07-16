// Prisma 7 no longer auto-loads .env, and the datasource URL no longer lives in
// schema.prisma. Both happen here instead.
import "dotenv/config";
import { defineConfig } from "prisma/config";

const url = process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },

  // Deliberately conditional rather than prisma's `env("DATABASE_URL")` helper, which
  // throws while the config file is still LOADING. That breaks `prisma generate` —
  // which needs no database — and so breaks `npm install` (postinstall) on a fresh
  // clone that hasn't written .env yet. Commands that genuinely need a connection
  // still fail, just at the point of connecting, where the error makes sense.
  ...(url ? { datasource: { url } } : {}),
});
