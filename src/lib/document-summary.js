// Sum entered values and keep quantities with different units separate.
export function quantitySummary(items = []) {
  let cases = 0, hasCases = false;
  const quantities = new Map();
  for (const item of items) {
    if (!item || !String(item.name || '').trim()) continue;
    if (item.caseCount !== '' && item.caseCount != null && Number.isFinite(Number(item.caseCount))) {
      cases += Number(item.caseCount); hasCases = true;
    }
    if (item.qty !== '' && item.qty != null && Number.isFinite(Number(item.qty))) {
      const rawUnit = String(item.unit || '').normalize('NFKC').trim();
      const unit = /^(kg|キロ|キログラム)$/i.test(rawUnit) ? 'kg' : rawUnit || '単位未設定';
      quantities.set(unit, (quantities.get(unit) || 0) + Number(item.qty));
    }
  }
  const fmt = n => Number(n.toFixed(6)).toLocaleString('ja-JP', {maximumFractionDigits:6});
  const parts = [];
  if (hasCases) parts.push(`ケース ${fmt(cases)}`);
  for (const [unit, qty] of quantities) parts.push(`数量 ${fmt(qty)} ${unit}`);
  return parts.join(' / ');
}

export function combineInvoiceSubjects(subjects = []) {
  return [...new Set(subjects.map(s=>String(s || '').trim()).filter(Boolean))].join('・');
}

// Only simplify a repeated identical subject on an existing combined invoice.
export function displayInvoiceSubject(doc) {
  const subject = String(doc?.subject || '');
  if (doc?.docType !== '請求書' || !(doc?.sourceIds?.length)) return subject;
  const parts = subject.split('・').map(s=>s.trim());
  return parts.length > 1 && parts[0] && parts.every(s=>s===parts[0]) ? parts[0] : subject;
}
