# Exception: educational dataset browser

- **Status:** Scope accepted by the requesting user through the explicit request to integrate the supplied datasets without waiting for license evidence; source reuse rights are not independently verified.
- **Owner/reviewer:** Requesting user (explicit instruction in the Codex conversation, 2026-11-30; personal name and organizational role not recorded).
- **Expiry:** 2026-12-31, or before any production/public release, whichever comes first.
- **Affected rule:** `CONSTRAINTS.md` requires reuse rights to be confirmed before adding an external dataset; `database/README.md` previously kept all supplied tables local-only until source terms and permissions were established.
- **Exception scope:** Read-only browsing of `database/data/Nutrition/vdd_mon_an.json`, cleaned ViFoodRec recipes and ratings, and WinMart price snapshots through development/test API routes and the mobile **Kho dữ liệu** screen.
- **Reason:** The owner directed that the supplied data be integrated for the educational prototype despite not finding licenses for the scraped sources.
- **Files:** `server/src/services/database-browser.js`, `server/src/routes/database-browser.js`, `server/src/routes/api.js`, `server/server.js`, `app/src/services/api-client.cjs`, `app/src/features/database-browser/`, `app/src/features/home/HomeScreen.js`, `app/src/app/AppShell.js`, `app/src/navigation/routes.js`, and the database/server/architecture documentation.

The exception does not claim that a source has granted a license or that reuse rights have been legally verified. The browser preserves attribution, source URLs, source-row positions and SHA-256 snapshots. It discards rating user IDs after aggregation by recipe ID. Nutrition rows and recipe nutrition values remain as supplied; they are not inputs to nutrition calculation, personalized meal planning, allergy filtering, grocery generation, or budget evaluation. No recipe/price-to-nutrition join is inferred. The active server food catalog stays unchanged. Production startup does not load the snapshots, and dataset endpoints return unavailable in production.
