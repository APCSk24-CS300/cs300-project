import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    // the rich-text editor is a separate chunk loaded on demand, which is slower when many test files run at once
    testTimeout: 15_000,
    css: true,
    clearMocks: true,
    restoreMocks: true,
  },
});
