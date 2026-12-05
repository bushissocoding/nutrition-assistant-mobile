# Price Dataset License

The requesting contributor identifies the files in `database/data/price/` as their data. This notice licenses only material in these files that the contributor created or has authority to license. It does not transfer or replace rights held by third parties.

## Covered files

- `food_prices.json` — original low-confidence estimate ranges and their template arrangement (also embeds two retained exact-name WinMart observations excluded below)
- `food_prices.csv` — CSV representation of those records

The standalone `winmart_prices.json`, `winmart_prices.csv`, and `winmart_categories.json` files have been removed as redundant. Their removal does not grant redistribution rights in the two retained WinMart observations or historical copies.

## License for contributor-owned material

The contributor licenses their original contributions to the price estimate ranges and arrangement in `food_prices.json` and `food_prices.csv` under the **Creative Commons Attribution 4.0 International (CC BY 4.0)** license (`CC-BY-4.0`):

- License deed: <https://creativecommons.org/licenses/by/4.0/>
- Legal code: <https://creativecommons.org/licenses/by/4.0/legalcode>
- Suggested attribution: **Nutrition Assistant dataset contributor, price estimates in `database/data/price/food_prices.json`, CC BY 4.0.**

## Material not covered by this grant

The CC BY 4.0 grant above does **not** license third-party source material contained in these files:

- The two exact-name WinMart observations embedded in `food_prices.json` and `food_prices.csv` (`Củ đậu` SKU `10053939KG` and `Chôm chôm` SKU `10054822KG`) contain WinMart product names, SKUs, prices, and URLs. These are not relicensed here.
- Generated estimates are explicitly not retailer quotes. Their linked NIN food labels/codes remain subject to the separate nutrition-source terms and are not relicensed here.
- No third-party redistribution grant from WinMart or other rights holders is recorded here.

Do not mark retained WinMart observations as unconditionally CC BY 4.0 or redistribute excluded third-party material without confirmed reuse/redistribution permission. Generated estimate ranges are low-confidence demonstrations and must not be presented as current prices or used for budget calculations. See [`../LICENSES.md`](../LICENSES.md) for the directory-wide licensing notice.
