# Issue #4: Vietnamese food-composition data

**Reviewed:** 2026-11-26 (Asia/Saigon)

**Decision:** Prefer the Vietnamese food-composition tables published by the National Institute of Nutrition (NIN). No NIN food values are imported or served until redistribution rights are confirmed in writing.

## Findings

| Edition/source | What the source establishes | Rights status | Project decision |
|---|---|---|---|
| NIN *Vietnamese Food Composition Table* (2017) | FAO/INFOODS lists the 2017 table as print-only. NIN's official site hosts a book/PDF page, but the edition and reuse terms were not confirmed from that page. | No redistribution license or permission was verified. Public access to a PDF does not grant reuse rights. | Pending written permission. Do not copy, transcribe, bundle, or serve its values. |
| NIN *Vietnamese Food Composition Table* (2007) | FAO/INFOODS describes a PDF as free access. That access label does not specify a reuse license. | No redistribution permission or attribution terms were verified. | Pending written permission. Do not import values. |
| SMILING Vietnam table (2013) | FAO/INFOODS lists spreadsheets and value-level references; linked files were unavailable when reviewed. | No dataset-specific license or permission was verified. FAO general terms do not automatically clear third-party table rights. | Not selected as the active source. Obtain files and rights-holder terms before considering it. |

The source registry records NIN as the preferred source with editions 2007 and 2017, rights `unconfirmed`, and no imported rows. The active food catalog is empty with status `pending`. Source search, detail, sourced nutrient calculations, and meal-plan generation return unavailable; there is no fallback to prototype values. Synthetic fixtures remain test-only.

Historical diary, grocery, and meal-plan snapshots keep their original source IDs and versions. They are not relabelled as NIN data. Applied migrations remain unchanged to preserve migration history; a forward migration generalizes source identifiers for future authorized sources.

## Source links

- [NIN official book/PDF page](https://chuyentrang.viendinhduong.vn/viewfilenew/vi/thu-vien-sach-chuyen-nganh/189/1.html)
- [FAO/INFOODS record: 2017 Vietnam table](https://www.fao.org/food-composition/tables-and-databases/detail/%28viet-nam--2017%29-vietnamese-food-composition-table/en)
- [FAO/INFOODS record: 2007 Vietnam table](https://www.fao.org/food-composition/tables-and-databases/detail/%28viet-nam--2007%29-vietnamese-food-composition-table/en)
- [FAO/INFOODS record: 2013 SMILING Vietnam table](https://www.fao.org/food-composition/tables-and-databases/detail/%28vietnam--2013%29-smiling-food-composition-table-for-vietnam/en)
- [FAO/INFOODS international directory](https://www.fao.org/food-composition/tables-and-databases/)
- [FAO statistical database terms of use](https://www.fao.org/contact-us/terms/db-terms-of-use/)

## Work required before activation

1. Obtain written permission or a license from the rights holder, including attribution terms and permission for modified or derived records.
2. Record the exact edition, access date, row-level citations, preparation state, units, conversions, and transformation history for every imported value.
3. Have a qualified nutrition reviewer verify food identity, preparation, values, portions, and planner constraints.
4. Import through the existing strict catalog validator and approve the resulting change report before enabling the source.

## Registry and import safeguards

The source registry keeps NIN unconfirmed: `rights.license`, `rights.evidenceReference`, `rights.permittedActions`, `rights.verifiedBy`, `rights.verifiedOn`, and `rights.attribution` remain unset. Do not infer any permission from public access. Once written rights exist, update the registry with a controlled reference to the evidence and explicitly record permission to copy, transform, and redistribute, plus the exact attribution text. Keep private permission documents outside the repository.

Strict external records must carry provenance for identity, preparation, serving, and nutrition: source ID, exact source record and edition, row/cell reference, access date, and method. Nutrient units and unknown values stay explicit. The importer validates a candidate and emits a deterministic change report; its output cannot target the active catalog, and a qualified reviewer must approve records before the serving loader accepts them. It performs no download or scraping. The synthetic fixture is validation-only: CI runs `npm run catalog:fixture`, and the importer refuses to write a `synthetic-fixture` catalog.

## User-supplied local intake (2026-11-28)

The user supplied `database/data/` and confirmed that written permission has not yet been obtained. The files have been inspected locally; their presence/public accessibility and educational purpose have not been recorded as a permission grant. No source rights or approved review statuses were changed, no source values were copied into the active catalog, and no historical snapshots or migrations were modified.

Inventory: 1,024 nutrition rows (JSON plus companion CSV), 2,150 retail price rows, 49 retail categories, 4,000 cleaned recipe rows, 4,296 and 1,213 raw recipe rows, and 182,678 rating rows. Raw and cleaned files are different processing stages, not independent sets to concatenate. The scraper source references a web API; the export is not established to be either the 2007 or 2017 printed edition.

The nutrition JSON SHA-256 is `801889077b279d6921a0a98d3c1412e73244879b8e696adf9bfda49969570aba`. Initial audit found one repeated source ID/code, two duplicate supported nutrient components, 1,022 blank component amounts, and 150 unit/range failures when checked against the application's 100 g limits. The latter are conditional review flags: the export does not establish a common 100 g basis. Absence under the conservative automatic key mapping: energy 3 rows, protein 1, fat 26, carbohydrate 39, fiber 653, sodium 32. Some synonyms need explicit reviewed mapping; absent values are not automatically zero.

Reproduce the metadata-only inspection with `npm run database:audit` and `npm run catalog:database:audit`. Conversion now has a dedicated manifest-based path described in `database/README.md`, including input digests, edition/permission scope, source component pointers, internal interpretations, explicit unit transformations, specialist review and change reporting. Recipe, price and rating integration still requires separate source terms and reviewed mappings; their fields are not used as nutrition or budget fallback.
