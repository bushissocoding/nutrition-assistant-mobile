# Local dataset intake

The nutrition input is the user-supplied NIN lookup snapshot. `recipe/food_recipes.json` and its CSV companion contain 1,024 rows linked to the nutrition snapshot by stable source-row IDs: five pilot recipes use hand-transcribed image lines, 806 use image OCR ingredient candidates pending manual review, five recipes transcribe ingredient lines from linked NIN PDFs, and 208 use project-generated recipe drafts where the image text or quantities are incomplete or inconsistent. All rows carry a low-confidence estimated-prepared-mass basis; only development/test consumes it, and no prepared mass is claimed as measured. `Canh rau nhút nấu bò` uses 131 g image-listed ingredients plus 300 ml estimated broth (431 g total). Dry rice gets an explicit absorbed-water estimate. Source nutrition amounts and price rows remain unchanged. The Bánh bột lọc transcription now uses the NIN-listed 60 g tapioca flour, 46 g shrimp and 10 g pork fat for its 298 kcal/plate source row; the 116 g ingredient total is a proxy serving basis, not a measured cooked yield. Xôi bánh khúc now includes the NIN-listed 4 g pork fat; its 203 g serving mass includes estimated preparation water. The Bánh tẻ row remains in the browser with its source line, but is excluded from meal planning because the listed 40 g component does not explain the source's 251 kcal recipe total. The ingredient catalog contains 2,068 labels; 1,846 are available for grocery/pantry selection and 222 need review, including 128 composition reviews. OCR candidate ingredient labels remain withheld from shopping until reviewed, with image text and hashes retained.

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
| `data/recipe/food_recipes.json` / `.csv` | Five hand-transcribed pilot rows, 806 image OCR candidate rows, five NIN PDF transcriptions, and 208 generated recipe fallbacks, one per nutrition source row | Every demo mass basis is estimated and low-confidence; OCR candidates still need manual review; no row claims a measured cooked yield |
| `data/price/food_prices.json` / `.csv` | Price rows keyed to nutrition source-row IDs | Retains two exact-name WinMart observations inline (undated, redistribution rights unestablished) plus 1,022 category estimate ranges; nonmatching WinMart price/category snapshots were removed. Persisted rows remain `budgetEligible:false`; only the development/test planner consumer computes estimate midpoints under the time-limited exception |
| `data/ingredients/ingredients.json` | Deduplicated recipe ingredient labels, source text, image references and unit metadata | Generated from recipe rows; OCR entries retain source text and hashes and need review; ambiguous units and combined/optional labels are not selectable; linked NIN labels remain subject to their separate rights status |

The aligned nutrition, recipe, and price builder is [`scripts/generate-aligned-food-data.js`](scripts/generate-aligned-food-data.js). Recipe mass estimates can be previewed with `npm run database:recipes:estimate-mass` and applied with `npm run database:recipes:estimate-mass -- --apply`; then rebuild the ingredient catalog with `npm run ingredients:build`. The database browser checks that the ingredient catalog matches the recipe snapshot and recomputes each estimated mass before using it. Ingredient measurements preserve their dimension: mass uses g/kg, volume uses ml/l, and count units stay explicit. Mixed-dimension or unsupported rows are withheld from grocery selection; grams and millilitres are never directly converted. Combined labels and alternatives keep their source occurrences but remain unavailable for grocery selection until each component has a clear amount. OCR candidate ingredient labels are also withheld until manually reviewed. Estimated prices retain explicit 100 g or 100 ml bases. The temporary development/test planner exception uses the midpoint of eligible category price ranges and excludes both undated WinMart observations; these low-confidence values are not current store prices. Recipe steps and fallback quantities are still draft references, and the linked source nutrition does not verify the recipe composition.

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
