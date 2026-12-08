# Release 143 browser regression
Run against an isolated Vite development server only; all API traffic is intercepted and synthetic.
Requires Node 22+, Playwright and Chromium (install Playwright separately or provide PLAYWRIGHT_RUNTIME and CHROMIUM_PATH).
1. npm ci
2. npm run dev -- --port 41873
3. npm install --no-save playwright && npx playwright install chromium
4. node --experimental-strip-types tests/browser/release-143.mjs

QA_ACTIONS_ONLY=1 skips the 52-screen matrix. QA_EVIDENCE_DIR changes the results directory.
The suite fails for uncaught browser errors, page overflow, incorrect common tokens, and failed functional assertions.
Unmocked endpoints are reported; they do not prove integration functionality. No production URLs are accessed.
