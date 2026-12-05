# Local dataset intake

The nutrition input is the user-supplied NIN lookup snapshot. The previous recipe exports and unmatched retail rows are removed from the active browser tables. `recipe/food_recipes.json` and its CSV companion contain one original draft linked to every nutrition row by its stable source-row ID. `price/food_prices.json` and its CSV companion have the same row links: two exact product-name matches retain their supplied WinMart values, and every other food receives a low-confidence category estimate. `ingredients/ingredients.json` is generated from those recipe drafts and contains 877 deduplicated labels from 1,024 drafts; 793 are available for grocery/pantry selection, while 84 combined or optional labels await quantity review. Each record keeps recipe IDs, source snapshot, linked food IDs, and dimension-safe unit metadata. In `development`/`test`, the NIN snapshot backs food search/browsing, gram-based diary calculations, grocery/pantry lookup, and 12 deterministic prototype meal templates over complete 6-nutrient records. Generated recipes remain draft references and never feed nutrient calculations. Under the user-directed, time-limited exception, meal-plan budget checks use the midpoint of each of the 1,022 category ranges as a per-food estimate, while excluding both undated WinMart observations. This is not a current-store price source; production does not load or expose these files. See [`data/LICENSES.md`](data/LICENSES.md) and [`data/ingredients/LICENSE.md`](data/ingredients/LICENSE.md) for attribution and scope.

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
| `data/recipe/food_recipes.json` / `.csv` | Original recipe drafts, one per nutrition source row | Check ingredients and methods; drafts remain display-only until reviewed |
| `data/price/food_prices.json` / `.csv` | Price rows keyed to nutrition source-row IDs | Retains two exact-name WinMart observations inline (undated, redistribution rights unestablished) plus 1,022 category estimate ranges; nonmatching WinMart price/category snapshots were removed. Persisted rows remain `budgetEligible:false`; only the development/test planner consumer computes estimate midpoints under the time-limited exception |
| `data/ingredients/ingredients.json` | Deduplicated recipe ingredient labels and unit metadata | Generated from the project recipe drafts; ambiguous or unsupported units and combined/optional labels are not selectable; linked NIN labels remain subject to their separate rights status |

The aligned nutrition, recipe, and price builder is [`scripts/generate-aligned-food-data.js`](scripts/generate-aligned-food-data.js). The ingredient catalog is rebuilt with `npm run ingredients:build`; the database browser verifies that its stored source hash and records match the recipe input before serving it. Ingredient measurement metadata preserves the draft's observed dimension: mass uses g/kg, volume uses ml/l, and count units remain explicit. Mixed-dimension or unsupported rows are withheld from grocery selection; grams and millilitres are never converted. Combined comma-separated labels and alternatives/optional labels retain their original recipe occurrences and attribution, but remain unavailable for grocery selection until separate quantities can be resolved. Estimated prices use explicit 100 g or 100 ml bases. For the temporary development/test planner exception only, each eligible 100-base-unit category range contributes its per-row midpoint to an estimate; the two undated WinMart observations are excluded. These low-confidence values are not current store prices. Recipe ingredients and steps are draft references; linked nutrition records do not describe the draft's actual nutrients.

The user-directed educational-browser exception is recorded in [`docs/exceptions/database-browser-education.md`](../docs/exceptions/database-browser-education.md). The browser displays source attribution, source-row references and local file hashes. It does not mark sources as licensed or promote them into the serving food catalog.

## Hospital diet guideline intake

`data/hospital-diets/hospital_diets.json` contains 104 canonical diet families transcribed from Quyết định 2879/QĐ-BYT (2006-08-10): 67 adult regimes and 37 pediatric families, with pediatric nutrient structures retained separately by age group. The pediatric TN10 family has a `PED-` catalog code to distinguish it from the adult TN10 code; each printed age-specific code remains in provenance. The catalog records the 81-page source PDF SHA-256, source page/section, and raw code anomalies reconciled against Part III (pages 70–80). Its source-rights determination and attribution basis are documented in `data/hospital-diets/LICENSE.md`; clinical review remains outstanding. All records are `source-verified-awaiting-clinical`, not planner-eligible, and have empty hard-limit suggestions. Chronic adult `demoPrefillExample` values use only absolute kcal/g/mg figures from the 50–55 kg reference structure and require doctor confirmation; they are not medical advice. Run `python server/scripts/extract-hospital-diets.py` with `pdfplumber` installed to reproduce the dataset, then validate with `npm run hospital-diets:validate`.

In development/test, the read-only `GET /api/v1/datasets/hospital-diets` endpoint supports bounded `q`, `limit`, `offset`, disease-group/label `category`, and validated `conditionType` filters. The dataset is not merged into the food catalog or meal planner; production keeps the dataset browser unavailable.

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
