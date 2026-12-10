/**
 * Fold Vietnamese diacritics and normalize whitespace for case/accent-insensitive matching.
 */
function foldVietnamese(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLocaleLowerCase('vi')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizeRawQuery(value) {
  return String(value || '')
    .normalize('NFC')
    .toLocaleLowerCase('vi')
    .trim()
    .replace(/\s+/g, ' ');
}

function hasWholeWord(haystack, needle) {
  return (` ${haystack} `).includes(` ${needle} `);
}

/**
 * Score how well an item's primary name (and optional secondary fields) matches a query.
 * Preserves diacritic-exact matches above diacritic-folded matches (e.g. "Phở" > "Phô mai").
 * Returns 0 when there is no match, or a positive integer score (higher is better).
 */
function scoreSearchMatch(query, primaryName, secondaryText = '') {
  const rawQuery = normalizeRawQuery(query);
  const foldedQuery = foldVietnamese(query);
  if (!foldedQuery) return 1;

  const rawName = normalizeRawQuery(primaryName);
  const foldedName = foldVietnamese(primaryName);

  if (rawName && rawQuery && rawName === rawQuery) return 100;
  if (foldedName && foldedName === foldedQuery) return 90;

  if (rawName && rawQuery) {
    if (rawName.startsWith(`${rawQuery} `)) return 85;
    if (rawName.startsWith(rawQuery)) return 80;
    if (hasWholeWord(rawName, rawQuery)) return 70;
    if (rawName.includes(rawQuery)) return 60;
  }

  if (foldedName) {
    if (foldedName.startsWith(`${foldedQuery} `)) return 50;
    if (foldedName.startsWith(foldedQuery)) return 40;
    if (hasWholeWord(foldedName, foldedQuery)) return 30;
    if (foldedName.includes(foldedQuery)) return 20;
  }

  if (secondaryText) {
    const foldedSecondary = foldVietnamese(secondaryText);
    if (foldedSecondary.includes(foldedQuery)) return 10;
  }

  return 0;
}

function rankSearchMatches(items, query, getPrimaryName, getSecondaryText) {
  const foldedQuery = foldVietnamese(query);
  if (!foldedQuery) return items;
  const scored = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const primary = getPrimaryName(item) || '';
    const secondary = getSecondaryText ? getSecondaryText(item) : '';
    const score = scoreSearchMatch(query, primary, secondary);
    if (score > 0) {
      scored.push({
        item,
        score,
        nameLength: normalizeRawQuery(primary).length,
        index,
      });
    }
  }
  scored.sort((a, b) => (b.score - a.score) || (a.nameLength - b.nameLength) || (a.index - b.index));
  return scored.map(entry => entry.item);
}

module.exports = {
  foldVietnamese,
  rankSearchMatches,
  scoreSearchMatch,
};
