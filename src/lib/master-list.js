// Normalize only the search keys. Keep the original labels and master codes intact.
function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/[ぁ-ゖ]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 96));
}

export function masterSearch(query, fields) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return () => true;
  return row => {
    const values = fields.map(key => normalize(row[key]));
    if (row.tel) values.push(normalize(row.tel).replace(/[\s()-]/g, ''));
    return terms.every(term => values.some(value => value.includes(term)));
  };
}

export function toggleFilter(filters, key, value) {
  const next = {...filters};
  const text = String(value ?? '');
  if (next[key] === text) delete next[key];
  else next[key] = text;
  return next;
}

export function productMargin(product) {
  return product.purchasePrice && product.price && Number(product.price) > 0
    ? Math.round((1 - Number(product.purchasePrice) / Number(product.price)) * 100) : null;
}

const numeric = new Set(['price','purchasePrice','taxRate','stock','margin']);
const collator = new Intl.Collator('ja', {numeric:true});
export function sortMaster(rows, key, direction) {
  const number = numeric.has(key);
  function value(row) {
    const raw = key === 'margin' ? productMargin(row) : row[key];
    if (raw == null || String(raw).trim() === '') return null;
    if (!number) return String(raw);
    return Number.isFinite(Number(raw)) ? Number(raw) : null;
  }
  return [...rows].sort((a,b) => {
    const left = value(a), right = value(b);
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    const cmp = number ? left-right : collator.compare(left,right) || left.localeCompare(right,'ja');
    return direction * cmp;
  });
}

export function filterProducts(products, {query, filters, onlyNegative, showArchived, pendingOnly}) {
  const matches = masterSearch(query, ['name','code','origin','category','unit']);
  const entries = Object.entries(filters);
  return products.filter(p => (showArchived || !p.archivedAt || onlyNegative)
    && (!pendingOnly || p.pendingReview)
    && (!onlyNegative || Number(p.stock) < 0)
    && entries.every(([key,value]) => String(p[key] ?? '') === value)
    && matches(p));
}
