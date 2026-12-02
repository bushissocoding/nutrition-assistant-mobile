# Exception: user-supplied database in local prototype

- **Status:** Scope accepted by the requesting user through explicit requests to integrate and use all supplied database files (2026-12-01). Upstream reuse rights are not independently verified; the dataset license notices still exclude third-party source material.
- **Owner/reviewer:** Requesting user (identity/organizational role not recorded).
- **Expiry:** 2027-01-01, or before any production/public release, whichever comes first.
- **Affected rule:** `CONSTRAINTS.md` requires reuse rights to be confirmed before adding external datasets; the catalog pipeline requires reviewed rights, source identity, and a qualified record review before serving those records.
- **Reason:** The user directed that the supplied database be integrated into the educational prototype and states that licenses for the supplied data are included.
- **Files:** `server/src/services/database-browser.js`, `server/src/routes/database-browser.js`, `server/src/routes/sourced-foods.js`, `server/server.js`, `server/src/routes/api.js`, `app/src/services/api-client.cjs`, `app/src/features/database-browser/`, `app/src/features/diary/`, `app/src/features/meal-planning/`, `app/src/features/grocery/`, and the database/server/architecture documentation.

## Scope

The development/test API reads the supplied nutrition JSON, cleaned ViFoodRec recipes/ratings, and WinMart price CSV/category snapshots. The Home **Kho dữ liệu** browser supports reference search. The NIN snapshot additionally backs source food search and server-side gram-based nutrient calculation in development/test. Production startup does not load or expose these files. The active catalog remains pending and empty; personalized meal-plan generation remains unavailable from this data.

Nutrition output maps only the explicit core component keys and supported units. Missing, duplicated, unsupported, or out-of-range values remain `null` and are never treated as zero. The source portal presents food values per 100 g edible portion ([NIN food lookup](https://viendinhduong.vn/vi/cong-cu-va-tien-ich/gia-tri-dinh-duong-thuc-pham)); the exact edition represented by the local snapshot is not identified. Every result includes the local file hash and row reference. Ratings aggregate by recipe ID and participant IDs are discarded. Recipe nutrition, unstructured ingredients, and product prices remain reference data; they do not feed meal recommendations, allergy evaluation, grocery generation from recipes, or budget estimates. No name-based recipe/price-to-nutrition joins are inferred.

This exception records the user's direction for a local educational prototype. It does not assert that an upstream publisher has granted rights, replace source-specific license terms, mark the catalog as licensed, or authorize public/production redistribution. The supplied license files currently state that upstream records are excluded from the contributor's CC BY grant. Keep their source attribution and access controls. Reconcile this notice with actual source grants before production or public release.
