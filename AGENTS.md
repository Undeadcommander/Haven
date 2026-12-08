# Haven (Item-finder) — Project Agent Guide

Static Vite + Firebase + Three.js home inventory & 3D room-scan web app deployed to GitHub Pages (`/Haven/`).

## Commands & Verification
- `npm test` — Node unit tests (`tests/*.test.js`).
- `npm run test:e2e` — Playwright E2E suite (`e2e/*.spec.js`). Supports `PLAYWRIGHT_PORT` (default `5173`) and auto-detects Playwright Chromium or Windows Edge (`CHROMIUM_PATH` optional).
- `npm run test:rules` — Firestore security-rules tests (requires Firebase emulator + Java 21; runs in CI).
- `npm run build` — Vite production build. GitHub Pages uses `npm run build -- --base=/Haven/` (`.github/workflows/pages.yml`).
- Performance/RAM/leak audits: `npm run audit:baseline`, `audit:bugs`, `audit:performance`, `audit:ram`, `audit:leaks`.

## Project Gotchas
- **Repo vs folder name:** Local folder is `C:\T3 Code Projects\Item-finder`, remote is `Undeadcommander/Haven` (`--base=/Haven/`). Never hardcode `/Item-finder/` in asset/base URLs.
- **Mocks vs live Firebase:** `e2e/` fixtures mock Firebase/auth and simulate WebXR depth capture. Explicitly call out what was mocked vs live-tested; do not claim live Google sign-in or multi-device sync fixes without reproducing the real flow.
- **3D scan safety:** Validate GLB/OBJ geometry limits and reject morph targets in `src/scan-limits.js` / `src/scan-model.js` *before* handing buffers to Three.js.
- **Deploy branch:** `.github/workflows/pages.yml` deploys from `main` (enforced by GitHub Pages branch policy). Use worktrees/PRs and merge to `main` rather than deploying feature branches directly.
