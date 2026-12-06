# Nutrition mass estimation work log

## Completed

- [x] Keep original source nutrient values intact and calculate per-100-g demo candidates from explicit, labeled mass bases.
- [x] Add class-specific water estimates, including 300 ml for `Canh rau nhút nấu bò` and absorbed cooking water for dry rice.
- [x] Apply low-confidence estimated prepared mass to all 1,024 linked recipes.
- [x] Use five hand-transcribed image rows and 122 complete OCR candidate rows; leave OCR names marked for manual review.
- [x] Use the project-generated draft amounts for the 897 remaining rows with incomplete image quantities.
- [x] Rebuild the recipe CSV and grocery-reference catalog while preserving source-row alignment and review metadata.
- [x] Leave nutrition and price source datasets unchanged.
- [x] Generate a feasible three-meal plan from the 254 complete local records and include the mass-estimate warning.

## Remaining

- [ ] Run all repository-required unit, UI, and API checks.
- [ ] Run evidence validation and database audits.
- [ ] Verify the mobile menu flow with ADB at `D:\Android\Sdk\platform-tools`.
- [ ] Review and commit the completed changes.
