# Dataset licensing

The requesting contributor identifies the files in this directory as their data. This notice licenses only material in those files that the contributor created or has authority to license. It does not transfer or replace rights held by other people or organizations.

## License for contributor-owned material

Unless a file-specific notice below says otherwise, the contributor licenses their original contributions to the datasets in this directory under the **Creative Commons Attribution 4.0 International (CC BY 4.0)** license:

- License deed: <https://creativecommons.org/licenses/by/4.0/>
- Legal code: <https://creativecommons.org/licenses/by/4.0/legalcode>
- Suggested attribution: **Nutrition Assistant dataset contributor, dataset files in `database/data/`, CC BY 4.0.** Identify changes and retain source attribution notices that accompany any reused material.

CC BY 4.0 permits sharing and adaptation, including commercial use, with attribution and other conditions in the legal code. The license is irrevocable for recipients who comply with its terms. It should be applied only to material for which the contributor holds the necessary rights.

## Per-dataset license files

- [`Nutrition/LICENSE.md`](Nutrition/LICENSE.md) — Nutrition snapshot files (`vdd_mon_an.json`, `vdd_mon_an.csv`)
- [`price/LICENSE.md`](price/LICENSE.md) — Category estimate ranges plus the two retained exact-name WinMart observations embedded in `food_prices.{json,csv}` (standalone WinMart snapshot files removed)
- [`recipe/LICENSE.md`](recipe/LICENSE.md) — Original recipe drafts; upstream recipe exports are excluded and removed from the current checkout

## Material not covered by this grant

The CC BY 4.0 grant above does **not** license third-party content or rights in the source material represented in the files. In particular:

| Files | Excluded material / current status |
|---|---|
| `Nutrition/vdd_mon_an.json` and `Nutrition/vdd_mon_an.csv` | Food records, nutrition values, and image links retrieved from `viendinhduong.vn` (`../food_data_scrape.py`), attributed to the National Institute of Nutrition (Viện Dinh dưỡng, Bộ Y tế Việt Nam). The exact source edition and permission to copy or redistribute remain unverified. |
| Previous `recipe/Raw Dataset/*.csv` and `recipe/Clean Dataset/*.csv` exports | Upstream recipe text, images/links, and rating records attributed to Cooky, Món Ngon Mỗi Ngày and ViFoodRec. These files are removed from the current checkout; no redistribution grant is recorded here. |
| Two retained exact-name WinMart observations in `price/food_prices.json` and `price/food_prices.csv` (standalone `winmart_prices.*` and `winmart_categories.json` removed) | The two retained exact-name product observations remain third-party WinMart material; no redistribution grant is recorded here. |
| `Nutrition/vdd_mon_an.json` and `.csv` | Food names and row identifiers reused as reference labels in the recipe and price files remain covered by the nutrition-source rights status above; this notice does not grant rights in those upstream labels or nutrient values. |

The project-authored recipe descriptions and low-confidence price estimate ranges in `recipe/food_recipes.json` and `price/food_prices.json` are covered only to the extent of the contributor-owned wording, template output and arrangement. Linked NIN names and codes, and the two exact WinMart observations, are not relicensed by this notice. The price estimates are explicitly illustrative and must not be presented as retailer quotes.

An absent or unverified third-party license is not replaced by this notice. Keep the repository's source attribution and access controls, and obtain and record the relevant source permission before publicly redistributing excluded material. A source permission should identify the exact snapshot/files and permitted actions; merely having a copy does not establish redistribution rights.

## License metadata

For software package metadata, use `CC-BY-4.0` only to describe the contributor-owned portions above. Do not mark the complete source snapshots as unconditionally CC BY 4.0. The canonical license identifier and terms are maintained by Creative Commons at the links above.
