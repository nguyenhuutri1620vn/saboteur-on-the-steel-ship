import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { host: false, port: 5180, strictPort: true },
  test: { environment: "node" },
});
