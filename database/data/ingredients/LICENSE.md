# Ingredient Catalog Source and Reuse Notes

`ingredients.json` is reproducibly generated from `../recipe/food_recipes.json` by `server/scripts/build-ingredient-catalog.js`. It deduplicates ingredient names, records the source recipe IDs and snapshot hash, and carries the measurement units present in each recipe draft.

The project-authored recipe draft text and template arrangement are attributed under CC BY 4.0 as described in [`../recipe/LICENSE.md`](../recipe/LICENSE.md). Some ingredient labels are linked NIN food names and are not relicensed by that notice. Records retain `linkedNutritionFoodIds` and recipe IDs so those links remain traceable. The catalog is served only by the development/test data browser under the time-limited exception in [`../../../docs/exceptions/database-browser-education.md`](../../../docs/exceptions/database-browser-education.md); it is not promoted to the active food catalog or a public source.

Ingredient labels, draft amounts, and cooking methods have not been reviewed for identity, serving accuracy, allergens, or nutrient completeness. Unit choices are limited to recorded dimensions: grams/kilograms, millilitres/litres, or observed count units. There is no conversion between mass and volume.
