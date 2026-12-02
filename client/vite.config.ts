import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { host: false, port: 5173 },
  test: { environment: "node" },
});
