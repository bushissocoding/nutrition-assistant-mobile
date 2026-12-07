# Pilot: estimated prepared mass for five dishes

Status: applied to the demo recipe, nutrition-calculation, and grocery-reference pipeline. The nutrient amounts in the supplied nutrition snapshot remain unchanged. All five pilot bases remain marked as low-confidence estimates pending independent review.

## Method

Per-100-g values are calculated as **unchanged source nutrient amount × 100 ÷ estimated prepared mass**. The estimated mass is stored separately from the gram amounts transcribed from the image. Water is added only for a dish that needs it: 300 ml for one serving of canh, and an estimated 162 ml absorbed by 120 g dry rice. No evaporation or trimming loss is subtracted. This is a demo estimate, not a measured cooked yield or a verified serving mass.

| Code / dish | Image-listed ingredients | Listed grams | Estimated added water | Denominator | Source energy, unchanged | Candidate energy / 100 g |
|---|---|---:|---:|---:|---:|---:|
| VPF-000432 · Cá trích hộp sốt cà chua | Fish 155 g | 155 g | 0 ml | 155 g | 198 kcal | 127.742 kcal |
| VPF-000013 · Cơm sườn | Pork rib 85 g; dry rice 120 g; cucumber 40 g; tomato 8 g | 253 g | 162 ml absorbed by rice | 415 g | 616 kcal | 148.434 kcal |
| VPF-000178 · Rau khoai lang xào tỏi | Sweet-potato greens 130 g; garlic 10 g; oil 8 g; MSG 1 g; seasoning 2 g | 151 g | 0 ml | 151 g | 114 kcal | 75.497 kcal |
| VPF-000150 · Thịt lợn ba chỉ rang cháy cạnh | Pork belly 300 g; sugar 5 g; salt 1 g | 306 g | 0 ml | 306 g | 798 kcal | 260.784 kcal |
| VPF-000034 · Canh rau nhút nấu bò | Water mimosa 100 g; beef 30 g; seasoning 1 g | 131 g | 300 ml broth | 431 g | 84 kcal | 19.490 kcal |

The matching source nutrient component hashes, unchanged amounts, and full candidate nutrients are recorded in [`nutrition-data-pilot.json`](nutrition-data-pilot.json). Missing source values stay `null`.

## Bulk coverage and review labels

- 1,024 of 1,024 recipe rows now have a separate low-confidence `estimated-prepared-mass` basis.
- Five pilot recipes use the hand-transcribed image lines above.
- 806 additional rows use OCR ingredient candidates from source images. Their source text, image links, and hashes are attached; labels and amounts are awaiting manual review and are withheld from grocery selection until reviewed. 231 rows were re-read with in-memory upscaling, contrast adjustment, and alternate OCR layouts.
- The other 213 rows use the existing generated recipe draft amounts because their images had no readable ingredient list or their OCR quantities were incomplete or inconsistent. Their ingredient and water estimates are labeled as project-generated demo data.
- Recipe JSON and CSV, the deduplicated ingredient catalog, and [`nutrition-recipe-mass-estimates.json`](nutrition-recipe-mass-estimates.json) are aligned. Nutrition and price source files are unchanged.
- The development/test planner has 253 records with complete core nutrients after mass recalculation. Every plan using estimated mass includes a low-confidence warning. This does not establish clinical suitability or allergy safety.

The OCR evidence artifact still marks every source row `needs-manual-review`. OCR text is not presented as verified transcription. Unitless ingredient quantities are retained with their raw amount text and an inferred-unit/decimal scale reason; candidate lists that imply physically implausible energy density or exceed a 3,000 g input-mass ceiling are rejected. The source image and nutrition values are used only in this course-project demo with attribution to Viện Dinh dưỡng; this is not a claim of clinical validation or public redistribution rights.
