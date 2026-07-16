import "dotenv/config";
import { defineConfig } from "vitest/config";

// Node environment only: everything tested so far (money, and later pool/lifecycle)
// is pure. The frontend track adds a jsdom project when it has components to render.
//
// `dotenv/config` above loads .env the same way prisma.config.ts does — Vitest
// doesn't do this itself. Needed from B3 on: lib/rooms.test.ts talks to the real
// local Postgres and skips itself when DATABASE_URL isn't set.
export default defineConfig({
  // Resolves the "@/*" alias from tsconfig.json natively — no plugin needed.
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts", "test/**/*.test.ts", "mocks/**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**", "lib/generated/**"],
  },
});
