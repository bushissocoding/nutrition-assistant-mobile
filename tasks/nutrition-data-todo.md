# Nutrition mass estimation work log

## Completed

- [x] Keep original source nutrient values intact and calculate per-100-g demo candidates from explicit, labeled mass bases.
- [x] Add class-specific water estimates, including 300 ml for `Canh rau nhút nấu bò` and absorbed cooking water for dry rice.
- [x] Apply low-confidence estimated prepared mass to all 1,024 linked recipes.
- [x] Use five hand-transcribed image rows and 584 OCR candidate rows; leave OCR names and quantities marked for manual review.
- [x] Use the project-generated draft amounts for the 435 remaining rows with incomplete or inconsistent image quantities.
- [x] Rebuild the recipe CSV and grocery-reference catalog while preserving source-row alignment and review metadata.
- [x] Leave nutrition and price source datasets unchanged.
- [x] Keep the development/test planner linked to the 253 complete local records and include the mass-estimate warning.

## Verification

- [x] Run all repository-required unit, UI, and API checks.
- [x] Run OCR evidence validation and database audits.
- [x] Review source, generated recipe/catalog diffs, and unchanged nutrition/price inputs.

OCR-derived rows remain candidates awaiting manual image review; rows with unreadable or inconsistent image quantities retain clearly labeled project-generated demo recipes.
