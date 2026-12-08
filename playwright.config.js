import { existsSync } from "node:fs";
import { chromium, defineConfig } from "@playwright/test";

function resolveBrowserPath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  if (process.env.CI) return undefined;
  try {
    if (existsSync(chromium.executablePath())) return undefined;
  } catch {
    // Fall through to system browser discovery.
  }
  if (process.platform === "win32") {
    for (const edge of [
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    ]) {
      if (existsSync(edge)) return edge;
    }
  }
  if (existsSync("/usr/bin/chromium")) return "/usr/bin/chromium";
  return undefined;
}

const port = Number(process.env.PLAYWRIGHT_PORT || 5173);

export default defineConfig({
  testDir: "./e2e",
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI && Boolean(process.env.PLAYWRIGHT_REUSE),
  },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions: {
      executablePath: resolveBrowserPath(),
      args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
    },
  },
});
