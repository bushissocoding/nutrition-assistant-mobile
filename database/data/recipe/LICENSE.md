# Recipe Dataset License

The requesting contributor identifies the files in `database/data/recipe/` as their data. This notice licenses only material in these files that the contributor created or has authority to license. It does not transfer or replace rights held by third parties.

## Covered files

- `Raw Dataset/food_dataset_cookyweb.csv`
- `Raw Dataset/food_dataset_mnmnweb.csv`
- `Clean Dataset/foods.csv`
- `Clean Dataset/ratings.csv`

## License for contributor-owned material

The contributor licenses their original contributions to the files in this directory (such as contributor-authored cleaning, edits, or arrangement, to the extent protectable and licensable) under the **Creative Commons Attribution 4.0 International (CC BY 4.0)** license (`CC-BY-4.0`):

- License deed: <https://creativecommons.org/licenses/by/4.0/>
- Legal code: <https://creativecommons.org/licenses/by/4.0/legalcode>
- Suggested attribution: **Nutrition Assistant dataset contributor, contributor-owned additions in `database/data/recipe/`, CC BY 4.0.**

## Material not covered by this grant

The CC BY 4.0 grant above does **not** license third-party or upstream content contained in these files:

| File | Excluded material / current status |
|---|---|
| `Raw Dataset/food_dataset_cookyweb.csv` | Recipe text, nutrition fields, and `image.cooky.vn` links attributed to Cooky (`cooky.vn`) and upstream ViFoodRec compilation. No redistribution grant is recorded here. |
| `Raw Dataset/food_dataset_mnmnweb.csv` | Recipe text, nutrition fields, and `monngonmoingay.com` links attributed to Món Ngon Mỗi Ngày (`monngonmoingay.com`) and upstream ViFoodRec compilation. No redistribution grant is recorded here. |
| `Clean Dataset/foods.csv` | Upstream ViFoodRec recipe compilation (Chi Thanh Dang, Thuy Hong Thi Dang, and Quoc An Tran Huynh; <https://github.com/QuocAn55/A-New-Dataset-and-Empirical-Evaluation-for-Vietnamese-Food-Recommendation-System>, <https://aclanthology.org/2024.paclic-1.4/>) and inherited `monngonmoingay.com` content/links, except for contributor-authored cleaning/modifications to the extent separately licensable. |
| `Clean Dataset/ratings.csv` | Upstream ViFoodRec rating records (`userId`, `foodId`, `rating`) and any personal or pseudonymous information. This notice does not establish whether the records are synthetic, whether privacy rights are cleared, or whether the records may be redistributed. |

Do not mark the complete upstream recipe or rating datasets as unconditionally CC BY 4.0 or redistribute excluded material without confirmed upstream and third-party rights and privacy clearance. See [`../LICENSES.md`](../LICENSES.md) for the directory-wide licensing notice.
