'use strict';

function formatIngredientAmount(amount, unit = 'g') {
  if (!Number.isFinite(amount) || amount < 0) return '—';
  const rounded = Math.round(amount);
  if (amount > 0 && rounded === 0) return `dưới 1 ${unit}`;
  return `${rounded} ${unit}`;
}

module.exports = { formatIngredientAmount };
