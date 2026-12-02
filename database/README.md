# Local dataset intake

The files in `data/` are user-supplied snapshots. See [`data/LICENSES.md`](data/LICENSES.md) and the per-dataset notices for their exact scope; those notices exclude upstream source records and do not establish public redistribution rights. Development/test reads the NIN nutrition JSON, cleaned ViFoodRec recipes and ratings, and WinMart price CSVs directly without running scrapers. A user-directed prototype exception also permits server-side sourced food search and gram-based nutrition calculation against the local NIN snapshot in development/test. Invalid or ambiguous component values remain unknown. Production does not load or expose these snapshots. Meal planning, allergy evaluation, and budget calculation do not use these datasets. Historical snapshots and Supabase migrations are unchanged.

## Inspect all files without importing values

Run from the repository root (Node and Python 3 standard library only):

```sh
npm run database:audit
npm run catalog:database:audit
```

The inventory reads JSON and CSV, records SHA-256 checksums, row counts, headers and malformed CSV counts. It handles quoted multiline CSV rows. It does not print nutrition amounts, recipe text, prices or rating user IDs. The nutrition audit reports blank values, duplicate IDs/codes/components, unmapped keys, missing supported nutrients, and unit/range failures. Diagnostic `rowIndex` and `componentIndex` are zero-based positions in the original JSON. These are review findings, not automatic corrections. In particular, range failures are conditional on the application's 100 g schema; the source file's basis has not yet been confirmed.

| Input | Role | Prerequisite before calculations, recommendations, or redistribution |
|---|---|---|
| `data/Nutrition/vdd_mon_an.json` | Primary nutrition input; CSV is a flattened companion | Local development/test calculation is covered by a user-directed exception. Production/catalog use still requires rights evidence, exact source identity/release, confirmed basis and reviewed row mappings |
| `data/recipe/Clean Dataset/foods.csv` | Recipe candidates | Rights for recipe text/images, source URLs/IDs, portion weights, ingredient-to-food ID mapping, allergy and preparation review before recommendations |
| `data/recipe/Raw Dataset/*.csv` | Original recipe exports | Retain separately for provenance; do not concatenate with cleaned rows or infer nutrition from recipe names |
| `data/price/winmart_prices.csv` / `.json` | Retail product snapshots | Reuse terms, access date/store scope, package quantity/unit and explicit product-to-ingredient mapping before budget calculations |
| `data/price/winmart_categories.json` | Retail categories | Same source terms; category is not a food identity |
| `data/recipe/Clean Dataset/ratings.csv` | Recommendation research input | Establish whether IDs/ratings are synthetic or real, rights and privacy review before personalized recommendations; never import as application accounts |

The recipe browser joins rating summaries only by the recipe dataset's explicit `food_id`/`foodId`; it does not expose participant IDs. It does not join recipes or prices to nutrition by name. Millilitres cannot become grams without an explicit food-specific density/conversion. Recipe nutrition is displayed as supplied and is not assumed to be per 100 g or per serving. The uploaded web export must not be labelled as the 2007 or 2017 book solely because those editions are listed in the registry.

The user-directed educational-browser exception is recorded in [`docs/exceptions/database-browser-education.md`](../docs/exceptions/database-browser-education.md). The browser displays source attribution, source-row references and local file hashes. It does not mark sources as licensed or promote them into the serving food catalog.

## Prepare a nutrition candidate after permission and review

1. Preserve the authorized original JSON. Resolve duplicate identities/components in a reviewed input revision with a change record; do not silently discard conflicting rows. Record its SHA-256 from the audit.
2. Copy `config/nutrition-import.example.json` to a local manifest. Supply the actual source ID, authorized edition/snapshot, access date, new catalog version, confirmed `basis: {"amount":100,"unit":"g","ediblePortion":true}`, basis evidence and comparison limitations. The example intentionally fails validation until completed.
3. Have the rights reviewer update a source registry with the actual license/grant, `evidenceReference`, `permittedActions` (`copy`, `transform`, `redistribute`), `verifiedBy`, `verifiedOn`, exact `attribution`, `permittedEditions` and `permittedInputSha256` arrays. The last two fields record which reviewed edition/file the permission covers; they are not substitutes for the written grant. Do not mark the live registry permitted merely to run a test.
4. Add one `records[raw.code]` mapping for every input row. It must contain `id` (stable kebab-case), `version`, `aliases`, `category`, `allergens`, `tags`, `preparation` (state/maturity), `serving` (amount in grams, household description, explicit conversions), `interpretationMethod` and `review` (approved status, actual reviewer/date). Empty allergy lists must be a reviewer decision, not an inferred default. The original Vietnamese/English names remain attached to the output. Internal preparation/serving interpretations use the project source groups, not the NIN source group.
5. Review components: the default keys are `nang-luong`, `chat-dam`, `chat-beo`, `chat-bot-duong`, `xo`, `natri`. For a supported synonym, supply `componentMap: {"carbohydrate":"carbohydrateG"}` only after review. All other keys must have an explicit `ignoredComponentKeys` disposition; this is recorded in the output, so unsupported vitamins are not silently discarded. Two components targeting one nutrient are rejected. Numeric strings are rejected; blank/null/absent amounts remain missing. Only explicit g/mg/µg conversions and Kcal spelling normalization are supported. `total_energy` is not a fallback for an absent energy component.
6. Produce separate, previously nonexistent candidate/report files:

```sh
npm run catalog:database:prepare -- \
  --input database/data/Nutrition/vdd_mon_an.json \
  --manifest /tmp/reviewed-nutrition-manifest.json \
  --sources /tmp/reviewed-source-registry.json \
  --previous server/data/foods.json \
  --output /tmp/nutrition-candidate.json \
  --report /tmp/nutrition-change-report.json
```

The command checks rights and specialist review, records checksums for source input, manifest and registry, and emits the existing catalog change-report format. Each changed record requires a new version, as does the catalog. Source row/component references identify JSON pointers in the exact input digest. The active catalog, source files and existing outputs cannot be overwritten by this command. Review the candidate/report and run the repository checks before a separate activation change. This command does not write to Supabase or alter historical provenance.

Public access and educational intent are recorded context; the issue's written-permission prerequisite remains pending. Keep local raw files and grants out of a release until their redistribution scope has been confirmed.
