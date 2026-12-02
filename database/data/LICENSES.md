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
- [`price/LICENSE.md`](price/LICENSE.md) — Retail price and category snapshot files (`winmart_prices.json`, `winmart_prices.csv`, `winmart_categories.json`)
- [`recipe/LICENSE.md`](recipe/LICENSE.md) — Raw and cleaned ViFoodRec recipe and rating files (`Raw Dataset/*.csv`, `Clean Dataset/*.csv`)

## Material not covered by this grant

The CC BY 4.0 grant above does **not** license third-party content or rights in the source material represented in the files. In particular:

| Files | Excluded material / current status |
|---|---|
| `Nutrition/vdd_mon_an.json` and `Nutrition/vdd_mon_an.csv` | Food records, nutrition values, and image links retrieved from `viendinhduong.vn` (`../food_data_scrape.py`), attributed to the National Institute of Nutrition (Viện Dinh dưỡng, Bộ Y tế Việt Nam). The exact source edition and permission to copy or redistribute remain unverified. |
| `recipe/Raw Dataset/food_dataset_cookyweb.csv` | Recipe text, images/links (`image.cooky.vn`), and other source material attributed to Cooky (`cooky.vn`) and upstream ViFoodRec compilation. No redistribution grant is recorded here. |
| `recipe/Raw Dataset/food_dataset_mnmnweb.csv` | Recipe text, images/links (`monngonmoingay.com`), and other source material attributed to Món Ngon Mỗi Ngày (`monngonmoingay.com`) and upstream ViFoodRec compilation. No redistribution grant is recorded here. |
| `recipe/Clean Dataset/foods.csv` | Upstream ViFoodRec recipe compilation (Chi Thanh Dang, Thuy Hong Thi Dang, and Quoc An Tran Huynh) and source material inherited from `monngonmoingay.com`, plus any separately authored cleaning or arrangement. The license covers only the contributor's own cleaning/arrangement to the extent those contributions are protectable and licensable. |
| `recipe/Clean Dataset/ratings.csv` | Upstream ViFoodRec rating records (`userId`, `foodId`, `rating`) and any personal or pseudonymous information. This notice does not establish that the records are synthetic, that privacy rights are cleared, or that the source data may be redistributed. |
| `price/winmart_prices.json`, `price/winmart_prices.csv`, and `price/winmart_categories.json` | Product descriptions, identifiers, images/links, prices, and category source material retrieved from WinMart (`winmart.vn`, `../winmart.py`) or other third parties. No redistribution grant is recorded here. |

An absent or unverified third-party license is not replaced by this notice. Keep the repository's source attribution and access controls, and obtain and record the relevant source permission before publicly redistributing excluded material. A source permission should identify the exact snapshot/files and permitted actions; merely having a copy does not establish redistribution rights.

## License metadata

For software package metadata, use `CC-BY-4.0` only to describe the contributor-owned portions above. Do not mark the complete source snapshots as unconditionally CC BY 4.0. The canonical license identifier and terms are maintained by Creative Commons at the links above.
