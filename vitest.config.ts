import { defineConfig } from "vitest/config";

// Node environment only: everything tested so far (money, and later pool/lifecycle)
// is pure. The frontend track adds a jsdom project when it has components to render.
export default defineConfig({
  // Resolves the "@/*" alias from tsconfig.json natively — no plugin needed.
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts", "test/**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**", "lib/generated/**"],
  },
});
