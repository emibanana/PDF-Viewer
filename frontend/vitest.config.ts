import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import tsconfigPaths from "vite-tsconfig-paths";
// oxlint-disable-next-line no-restricted-imports -- config runs in node, before the aliases exist
import { iconSvgr } from "./scripts/icons/svgrOptions.mts";
// oxlint-disable-next-line no-restricted-imports -- config runs in node, before the aliases exist
import { embedpdfEnginesPlugin } from "./scripts/embedpdfEnginesPatch.mts";

const frontendPackage: { dependencies: Record<string, string> } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
);

// Every @mantine/* package, so they share one pre-bundled core: one left
// unbundled imports its own copy and cannot see the bundled MantineProvider.
const MANTINE_PACKAGES = Object.keys(frontendPackage.dependencies).filter(
  (name) => name.startsWith("@mantine/"),
);

// Projects do NOT inherit the root test options, so every project silently ran
// at vitest's 5s default and printed all app stdout. Spread these into each one.
const TEST_DEFAULTS = {
  testTimeout: 10000,
  hookTimeout: 10000,
  // Threads spawn faster for local speed; CI keeps forks so a cross-file global
  // leak can't bleed between files in a shared process.
  pool: process.env.CI ? "forks" : "threads",
  // Mantine is hundreds of small ESM files that every component test re-imports;
  // pre-bundled it is one module (~250ms -> ~25ms of collect per file).
  deps: {
    optimizer: { web: { enabled: true, include: MANTINE_PACKAGES } },
  },
  // All our tests are designed to run in the browser
  testTransformMode: { web: ["**/*"] },
  onConsoleLog(_log: string, type: "stdout" | "stderr") {
    if (type === "stdout" && !process.env.VITEST_CONSOLE) return false;
  },
};

export default defineConfig({
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./src/editor/core/setupTests.ts"],
    css: false,
    exclude: [
      "node_modules/",
      "src/**/*.spec.ts", // Exclude Playwright E2E tests
      "src/editor/core/tests/test-fixtures/**",
    ],
    ...TEST_DEFAULTS,
    coverage: {
      reporter: ["text", "json", "html"],
      exclude: [
        "node_modules/",
        "src/editor/core/setupTests.ts",
        "**/*.d.ts",
        "src/editor/core/tests/test-fixtures/**",
        "src/**/*.spec.ts",
      ],
    },
    projects: [
      {
        test: {
          name: "core",
          ...TEST_DEFAULTS,
          include: ["src/editor/core/**/*.test.{ts,tsx}"],
          environment: "jsdom",
          globals: true,
          setupFiles: ["./src/editor/core/setupTests.ts"],
          // Transformed rather than externalized, so the engine patches apply.
          server: { deps: { inline: [/@embedpdf\/engines/] } },
        },
        plugins: [
          embedpdfEnginesPlugin(),
          iconSvgr(),
          react(),
          tsconfigPaths({
            projects: ["./tsconfig.core.vite.json"],
          }),
        ],
        esbuild: {
          target: "es2020",
        },
      },
      {
        test: {
          name: "studio",
          ...TEST_DEFAULTS,
          // The PDF processors only need Node's Blob/File; jsdom's Blob cannot wrap a Uint8Array.
          include: ["src/editor/studio/**/*.test.{ts,tsx}"],
          environment: "node",
          globals: true,
        },
        plugins: [
          tsconfigPaths({
            projects: ["./tsconfig.studio.vite.json"],
          }),
        ],
        esbuild: {
          target: "es2020",
        },
      },
      {
        test: {
          name: "scripts",
          include: ["scripts/**/*.test.ts"],
          environment: "node",
          testTimeout: 10000,
          hookTimeout: 10000,
          pool: process.env.CI ? "forks" : "threads",
        },
        plugins: [
          tsconfigPaths({
            projects: ["./tsconfig.core.vite.json"],
          }),
        ],
      },
    ],
  },
  esbuild: {
    target: "es2020",
  },
});
