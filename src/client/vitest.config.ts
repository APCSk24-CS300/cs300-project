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
    // the rich-text editor is a separate chunk loaded on demand, and the whole suite runs many jsdom files at once;
    // on a busy machine (antivirus, battery saver) a file that takes 7 s alone can take 30 s inside the suite
    testTimeout: 30_000,
    // 20 parallel jsdom workers made random tests time out on a 20-thread laptop; 8 is slower per file count but stable
    maxWorkers: 8,
    css: true,
    clearMocks: true,
    restoreMocks: true,
  },
});
