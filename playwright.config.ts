import { defineConfig } from "@playwright/test";
import { previewTarget } from "./tests/e2e/helpers";

const webkit = process.env.R19_E2E_ENGINE === "webkit";
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 2,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile: process.env.R19_E2E_RESULT ?? "artifacts/e2e/results.json",
      },
    ],
  ],
  use: {
    baseURL: previewTarget().base,
    browserName: webkit ? "webkit" : "chromium",
    channel: webkit ? undefined : "chrome",
    viewport: { width: 1440, height: 900 },
    trace: "off",
    screenshot: "off",
  },
});
