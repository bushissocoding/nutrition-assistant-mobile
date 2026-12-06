# Nutrition mass estimation plan and record

Repository acceptance bar: `AGENTS.md`, `CONSTRAINTS.md`, and `docs/architecture.md`.

## Applied demo method

- Keep all nutrient amounts and source rows unchanged.
- Calculate per-100-g candidates from unchanged source nutrient amounts divided by an estimated prepared mass.
- Keep image-listed ingredient grams, estimated water, estimated prepared mass, and measured cooked yield as separate values. No estimated mass is called verified or measured.
- Prefer complete image candidates where available; retain OCR text and mark OCR-derived ingredient names for manual review. Use the existing project-generated recipe draft where image quantities are incomplete.
- Estimate water only for relevant cooking methods and use food-class density estimates for recorded liquid volumes. Do not add arbitrary water to dry or ready-to-eat foods.
- Keep recipe rows, CSV, and grocery references aligned. Preserve source/image references and the estimate status.
- Leave price rows unchanged: category price bands are per-food estimates, not ingredient purchase prices.
- Use these values only in the course-project development/test demo. Keep the non-clinical and source-attribution notices.

## Completed

- [x] Read repository constraints and architecture.
- [x] Add deterministic source-mass summation, basis validation, and nutrient scaling without mutating source amounts.
- [x] OCR all 1,024 linked source images, keep both OCR reads, source hashes, row mapping, and manual-review status.
- [x] Normalize image candidates. 125 source rows have complete explicit mass candidates; 899 remain without complete candidates.
- [x] Hand-transcribe five pilot rows and add explicit water estimates: 300 ml broth for `Canh rau nhút nấu bò` and 162 ml absorbed by 120 g dry rice in `Cơm sườn`.
- [x] Apply a low-confidence estimated-mass basis to all 1,024 rows: 5 hand-transcribed pilots, 122 additional complete OCR candidates, and 897 generated recipe fallbacks.
- [x] Keep OCR names awaiting manual review out of grocery selection; retain their source text, image URL, hash, and source row.
- [x] Rebuild recipe JSON/CSV and the ingredient catalog; leave nutrition and price snapshots unchanged.
- [x] Enable the scoped estimate in development/test nutrition calculations and meal planning, with warnings and provenance.
- [x] Verify that the local planner has 254 complete six-nutrient records and creates three meals.

## Remaining before completion

- [ ] Run `npm run test:unit`, `npm run test:ui`, and `npm run test:api`.
- [ ] Run OCR evidence validation, database audit, and nutrition-structure audit.
- [ ] Verify the Android meal-planning flow with `D:\Android\Sdk\platform-tools`.
- [ ] Review the diff, check source nutrient and price files stayed unchanged, and commit.

## Known limits

| Limit | Handling |
|---|---|
| OCR can misread Vietnamese names or amounts | Keep raw text/image hashes; OCR ingredients need manual review and cannot be selected for shopping. |
| 899 rows have no complete image mass | Use the existing generated draft only as a clearly labeled low-confidence demo estimate. |
| Water and liquid density are estimates | Keep them explicit and separate; do not label a result measured or source-verified. |
| Source nutrient edition and public reuse rights are unsettled | Limit these values to the user-authorized student demo and retain attribution. |
| Recipe contents do not verify allergens or cross-contact | Keep allergen evidence unknown and planner allergy constraints fail closed. |
