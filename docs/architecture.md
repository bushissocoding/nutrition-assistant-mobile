# Project architecture

The repository uses a feature-first Expo client and a small layered Express API. The first implementation keeps the existing UI reference assets and sample API contract, while moving app code out of one large entry component.

Cross-platform pure domain rules live in `shared/domain/` when the app and API must apply the same deterministic validation or classification. The grocery measurement rules, hospital-diet scaling helpers, and food-image circular crop validation/layout math (`food-image-crop.cjs`) live here; the server services re-export them to preserve their existing boundary.

## Mobile app (`app/`)

```text
app/
├── App.js                         # Expo entry point
└── src/
    ├── app/AppShell.js             # App state and feature composition
    ├── navigation/routes.js        # Route keys and bottom-tab metadata
    ├── services/api.js             # HTTP client for the current API
    ├── theme/tokens.js             # Shared colors, spacing and radii
    ├── shared/components/          # Reusable presentation components
    └── features/
        ├── onboarding/             # Welcome, Supabase Auth, versioned consent and profile assessment
        ├── home/                   # Home shortcuts, selected-date diary, and daily summary
        ├── meal-planning/           # Preferences, plan generation and results
        ├── grocery/                 # Account-owned pantry and saved-plan shopping list
        ├── diary/                   # Account diary snapshots, edits, local-date history and totals
        ├── dashboard/               # Account API report and daily nutrient progress
        ├── profile/                 # Account profile, consent and lifecycle screens
        ├── chat/                    # Account-backed non-clinical assistant
        ├── notifications/           # Account event inbox, read state and push-aware settings
        ├── settings/                # Account security, consent, export/deletion and notifications
        ├── medical-record/          # Private health records and local PDF export
        └── personalization/         # Account preferences and on-device lab OCR review
```

Each feature owns its screen and feature-specific UI/state. Move a component to `shared/components/` only when multiple features genuinely reuse it. `AppShell` restores Supabase Auth sessions and hydrates account-owned consent/profile; diary totals and dashboard reports come from private account APIs. Account consent receipts are versioned, timestamped by Postgres, and append-only; profile, nutrition preferences, plans, diary, pantry, grocery, assistant chat, notifications and health-record metadata are owner-scoped behind RLS. Private health-record images use a private Storage bucket. SecureStore contains the Auth SDK session and the current account's Expo push token; notification content and read state live on the API.

Welcome/login/registration and email recovery use Supabase Auth; SMS recovery needs an operator-configured delivery provider. Account settings can change a password, verify a recovery phone, export all registered account modules and request staged deletion. The optional assistant sends only the typed message after separate consent (plus non-personal food reference rows matched from the local development snapshot/catalog on the server) and uses a stateless server-configured AI provider (Google Gemini `generateContent` or OpenAI Responses with storage disabled). Notifications are persisted per account and use a durable Expo Push outbox; the worker is a separate process. Health-record images are persisted only after consent and user review; OCR runs on-device first with a consent-gated stateless server transcription fallback and never interprets results. Account personalization is persisted and sent as a soft plan-ranking hint; confirmed target display is conditional on the patient's explicit confirmation. All live providers, the database, and the native OCR device path still require external configuration/verification.

## API (`server/`)

```text
server/
├── server.js                       # Express composition and middleware
├── scripts/build-ingredient-catalog.js # Rebuild the provenance-tracked recipe ingredient catalog
├── scripts/import-food-catalog.js  # Reproducible JSON catalog import/validation CLI
├── src/
│   ├── config/server-config.js     # Parse and validate startup environment once
│   ├── middleware/
│   │   ├── cors.js                  # Exact origin/method/header allowlist
│   │   ├── rate-limit.js            # Bounded per-process request limiter
│   │   ├── security-headers.js      # API security response headers
│   │   └── supabase-auth.js         # Provider-verified principal and user DB client
│   ├── routes/api.js                # API composition and existing route mapping
│   ├── routes/sourced-foods.js      # Authorized-source lookup and server nutrient calculation (currently pending)
│   ├── routes/meal-plans.js        # Consent-gated, account-owned plan snapshots
│   ├── routes/meal-entries.js       # Namespaced demo diary CRUD
│   ├── routes/shopping-lists.js     # Grocery CRUD and boundary validation
│   ├── routes/account-meal-entries.js # Account-owned diary and timezone summaries
│   ├── routes/nutrition-report.js   # Bounded account report aggregation
│   ├── routes/account-grocery.js    # Account-owned pantry and shopping-list API
│   ├── routes/chat.js               # Account-backed assistant chat APIs
│   ├── routes/health-records.js     # Private record metadata/source APIs
│   ├── routes/notifications.js      # In-app notification and push-device APIs
│   ├── routes/personalization.js    # Owner-scoped nutrition preferences
│   ├── repositories/catalog.js      # Validate/load catalog and its source registry
│   ├── repositories/meal-entry-repository.js # Namespaced demo entries and idempotency ledger
│   ├── repositories/shopping-list-repository.js # Namespaced demo grocery list
│   ├── repositories/account-meal-entry-repository.js # Account diary snapshots/idempotency
│   ├── repositories/account-grocery-repository.js # Account pantry and grocery operations
│   ├── repositories/meal-plan-repository.js # Account-scoped plan snapshots and idempotency
│   └── services/
│       ├── supabase/
│       │   ├── user-client.js       # Request-scoped publishable client with caller JWT
│       │   └── privileged-client.js # Separate server-secret client for internal operations
│       ├── nutrition.js             # Deterministic nutrient calculations
│       ├── food-source.js           # Pending Institute source contract and unavailable response
│       ├── sourced-meal-plans.js    # Exact registered-source ingredient mapping and profile constraints
│       ├── food-catalog.js          # Catalog schema, source-rights checks and diff report
│       ├── meal-entries.js          # Diary schema and timezone/date rules
│       ├── shopping-lists.js        # Grocery schema and item patch rules
│       ├── meal-planner.js          # Deterministic planner and soft ranking hints
│       ├── ingredient-catalog.js    # Recipe ingredient normalization and dimension-safe unit metadata
│       └── server-shutdown.js       # Bounded SIGINT/SIGTERM shutdown
├── data/                            # Versioned demonstration catalogs, source registry and synthetic fixture
├── tests/                            # Unit tests for domain, config and lifecycle rules
└── server.test.js                   # HTTP smoke tests (needs Express installed)
```

Keep HTTP concerns in routes, calculations/rules in services, and storage access behind repositories. Supabase Auth/Postgres and private Storage are the selected full-app identity and persistence layers. Strict production configuration, provider-verified identity middleware and request-scoped SDK constructors exist. Private feature APIs use verified identity, owner filters and RLS. Rate limiting is per process with bounded in-memory state; production deployments with multiple instances need a shared store. A dedicated CI job applies local migrations, runs pgTAP and exercises account APIs with synthetic Supabase Auth users through the mobile client's shared API module. This checkout has not run that job because Docker and the Supabase CLI are unavailable, and its first hosted result is pending. Private feature records use request-scoped clients and repositories; route handlers do not own database access.

Startup configuration is read and validated before opening the listener. `npm run api` optionally loads `server/.env`; runtime environment values take precedence. The root `.env` is for Expo `EXPO_PUBLIC_*` settings only. Signal handling belongs in the server lifecycle service, not feature routes.

Meal composition is mandatory: each core meal is either one complete prepared dish on its own, or a combination containing a staple, protein and a vegetable/soup side. There is no flexible soup-only fallback. Shared rules in `shared/domain/meal-roles.cjs` use the source dish name and recipe ingredients, exclude broth and MSG from staple detection, and restrict office rice lunches to lunch. Prepared restaurant-style noodle/rice dishes (and recognized porridge, sticky-rice and filled-bread dishes) use their original prepared serving mass, including servings above 500 g; plain staples and home-cooked sides remain scalable from 20–500 g. Foods without an eligible original serving mass cannot be scaled as a substitute. Both the MILP model and result validation enforce these rules for generation and retained-meal replacement. The `/api/v1` retained-portion input accepts integer grams up to 10,000 for these original servings; domain validation still enforces the catalog mass or scalable bounds. `portionMode` labels each returned portion, and algorithm v5 separates new generation from historical snapshots. Low-confidence demo mass estimates remain estimates, not measured serving weights.

## Current mobile-to-API contract

- `GET /api/v1/foods?q=...` — search the demonstration food catalog; response includes additive catalog version, source, unit and limitation metadata. The existing `/api/v1` food and nutrition fields remain available.
- `GET /api/v1/datasets/ingredients?q=...` — development/test-only search of the deduplicated recipe ingredient catalog. Results include recipe/source snapshots and only grocery-selectable records with unambiguous units; mass and volume conversions stay separate. Combined or optional source labels remain attributed but are withheld until per-item quantities can be resolved.
- `GET /api/v1/foods/browse?page=1`, `GET /api/v1/foods/search?q=...&page=1`, `GET /api/v1/foods/vietnam-nin/:recordId`, `POST /api/v1/nutrition/calculate-sourced` — development/test source browse/lookup (enriched with linked `recipeDraft` and `priceReference` reference metadata) and deterministic gram-based calculation from the local NIN snapshot. Provenance and missing-value metadata are returned; unknown/invalid values remain null. Production remains unavailable, and these routes do not fall back to the demo catalog.
- `POST /api/v1/nutrition/calculate` — deterministic nutrients for `{ items: [{ foodId, grams }] }`.
- `POST /api/v1/meal-plans/generate` — deterministic three-meal plan built directly from eligible foods by a MILP solver, with integer gram portions and per-food source/version provenance. Responses distinguish feasible, infeasible and unavailable results; allergies and `hardLimits` stay strict, while missed `targets` produce warnings. A supplied budget is a hard constraint only when selected foods have registered price/version metadata.
- `/api/v1/meal-entries` — demo-only diary CRUD, date filtering by IANA timezone, backend-calculated nutrients and idempotent create. The caller-provided demo namespace is not authentication or account ownership.
- `/api/v1/shopping-lists` — demo-only current grocery list created from a planner snapshot; item quantity/unit/purchased CRUD, idempotent create, and namespace purge. The caller-provided demo namespace is not authentication or account ownership.
- `GET /api/v1/me` — requires a Supabase Auth bearer token and returns only that verified account's ID; it does not load or persist a profile.
- `GET/PUT /api/v1/me/consent` — reads the latest account receipt or appends explicit choices with a database timestamp.
- `GET/PUT/DELETE /api/v1/me/profile` — reads, validates, saves or deletes the caller's own health profile after current required consent.
- `GET /api/v1/me/export` and `DELETE /api/v1/me` — export current identity, profile, consent, meal plans, diary, pantry and shopping lists; account deletion cascades owned rows before privileged Auth deletion.
- `POST/GET /api/v1/me/meal-plans` and `POST /api/v1/me/meal-plans/week` — create feasible saved snapshots from exact authorized source records, list owner-scoped history, and generate a seven-day proposal once when a week is first opened. Each saved date is replayable with idempotency, and a partial/infeasible weekly result includes its already-saved days so the client can retry without losing them. The planner blocks a meal signature from recurring for two intervening days and blocks an identical three-meal day against the prior 13 dates. In development/test, the user-directed local prototype exception also enables 12 deterministic templates over complete 6-nutrient NIN snapshot rows. Until 2027-01-01 or before public release, a daily `budgetVnd` may use per-food midpoints of 1,022 category ranges; exact-name WinMart observations are excluded and every result labels values as estimates. Allergy filtering in this local snapshot is driven by a clearly labeled synthetic fixture only, so its results demonstrate software behavior and do not establish food safety; unknown/unsupported coverage still fails closed. `red_flags` fail closed (`HEALTH_REVIEW_REQUIRED`), and `hard_limits` stay strict. Production remains unavailable while the active catalog is pending and continues to require source-reviewed allergen/cross-contact evidence. The migration enables owner RLS and per-account idempotency.

  In the client, only the current week and the following week are in the navigation range; opening the planner generates both visible weeks in order so the second week receives the current week's preceding history (up to 13 days). Editing sends retained meal portions as fixed inputs plus same-day exclusions for removed meals; the service first tries to preserve all retained meals, then retries the day without fixed meals if those constraints cannot be met. Saved meals already present in a partially populated week remain in the client while missing dates are filled.
- `/api/v1/me/meal-entries` and `/api/v1/me/nutrition-report` — authenticated diary CRUD and local-timezone summaries from server-resolved snapshots, preserving the source/version originally saved with each entry. Create and update also accept a user-reviewed `nutritionLabel`; the server validates its source values and calculates consumed-portion totals. These user-entered labels are marked unverified and remain distinct from registered catalog foods. `POST /api/v1/me/meal-entries/recognize-label` provides authenticated, stateless nutrition-label extraction without persisting or logging the image; configured server-side vision providers extract values, with a development/test local fallback when enabled. Reports accept a bounded daily range or one calendar month and include priced spending totals split between eat-out and home-cooked entries.
- `/api/v1/me/grocery/shopping-list` and `/api/v1/me/grocery/pantry` — account-owned list generation from a saved plan or manual mode, sourced item creation/batch merge, mark-all, quantity/purchased editing, atomic purchased-to-pantry sync, and pantry CRUD.
- `GET/PUT /api/v1/me/personalization` — owner-scoped meal preferences, reminder choice and target-display choice; the planner treats preferences as soft ranking hints.
- `/api/v1/me/chat` — private assistant thread/consent/turns (`/assistant`, `/assistant/consent`, `/assistant/turns`). Assistant requests require an explicit AI consent receipt.
- `/api/v1/me/health-records` — consent-gated private record CRUD, stateless lab-sheet image transcription (`POST /api/v1/me/health-records/ocr`, returning unconfirmed candidate rows without persisting image bytes or interpreting values), source image upload and short-lived owner-scoped source view; records can be included in account PDF/export.
- `/api/v1/me/notifications` — paginated account event inbox, read/read-all, simplified notification preferences (`inAppNotifications`, `pushEnabled`) and Expo token register/unregister. `npm run push:worker` runs durable outbox delivery separately from the API.
- `GET /health` — process liveness only; does not prove database or provider health.

> **User-directed scope removal**: Doctor booking (`/api/v1/me/care`), PayOS checkout/webhooks (`/api/v1/webhooks/payos`), and appointment-scoped doctor chat (`/api/v1/me/chat/appointments/:appointmentId/messages`) were intentionally removed from `/api/v1` and dropped via forward migration `supabase/migrations/202612080001_remove_doctor_and_payment_services.sql` (preserving `public.has_current_care_consent` and `public.assert_current_care_consent` for assistant RPCs).

Auth sessions use a chunked, failure-safe SecureStore adapter. Consent, profile, meal plans, diary/report, grocery, assistant chat, health records, notification state and nutrition preferences use verified bearer identity, request-scoped Supabase RLS and owner filters. Export covers the registered account modules; account deletion removes private record objects before Auth deletion and cascades the owned rows. The preferred nutrition source is the Vietnamese food-composition table published by the National Institute of Nutrition. The active catalog remains empty; production source lookup and meal-plan generation are unavailable. A development/test-only snapshot source supports food browse/search, gram-based diary calculations, authenticated prototype meal-plan templates over complete 6-nutrient records, and shopping-list derivation from saved plans. The demo planner applies strict exclusions from a synthetic allergen fixture, while unknown source coverage and non-demo/production paths fail closed. The Expo Push worker runs separately using Supabase service credentials and an optional Expo access token. Do not enter real health information until database, privacy, security and qualified reviews are complete. The planner is not a clinical recommendation engine.

## Release gates

All product modules have authenticated API/UI paths and synthetic contract tests. A production release still needs credentials and configured projects, database migration/RLS execution, native-device checks, source rights, monitoring and backup operators, support contacts, and privacy/security/clinical review. Track these in [`spec/SPEC-release-operations-v1.md`](../spec/SPEC-release-operations-v1.md) and [`docs/security-and-operations.md`](security-and-operations.md). The prior [`spec/SPEC-app-completion-v2.md`](../spec/SPEC-app-completion-v2.md) records an earlier demo-only increment; it is not the current capability map.

## Local database intake

`server/scripts/audit-database.py` inventories supplied CSV/JSON files with Python's standard library. `database/scripts/compute-food-image-crops.py` precomputes normalized main-dish circular crop boxes into `database/data/Nutrition/food_image_crops.json` (keyed by NIN image path and verified against `vdd_mon_an.json`'s SHA-256 without storing image binaries) for `FoodCircleAvatar` in `Thực đơn`. Developers can manually adjust crops in a centered circular avatar frame via the loopback-only desktop studio `npm run crops:studio` (`database/scripts/food-crop-studio.js`), which shares the pan/zoom/mask math in `shared/domain/food-image-crop.cjs` and saves `"manual": true` overrides that `compute-food-image-crops.py --force` preserves unless `--overwrite-manual` is passed. `server/scripts/prepare-database-catalog.js` handles reviewed nutrition candidate output and reports; `server/src/services/database-nutrition.js` owns deterministic mapping, unit conversion and audit logic and delegates catalog validation to `food-catalog.js`. Run `npm run ingredients:build` to regenerate the ingredient catalog from project recipe drafts; the API verifies its source checksum and records match the recipe input. A separate development/test data browser reads the NIN snapshot, generated recipe/price/ingredient datasets, and the provenance-tracked hospital-diet starter and exposes bounded API search. Generated recipes and the ingredient catalog retain draft/source metadata and do not feed nutrient totals. The local NIN snapshot backs food browse/search, gram-based diary calculations, and direct MILP meal planning over complete 6-nutrient records for authenticated saved plans and shopping-list derivation; it preserves provenance and maps missing, duplicated, unsupported, or out-of-range values to null. Hospital-diet data is read-only, not planner-eligible, and its clinical guidance remains unreviewed. None of these source records enter the active catalog or production serving. Under the time-limited user-directed exception, the prototype planner may compare a daily cap against per-food midpoint estimates from 1,022 category ranges; it excludes both undated WinMart observations and preserves row/source/version references. The user-directed exception is documented in [`docs/exceptions/database-browser-education.md`](../docs/exceptions/database-browser-education.md).
