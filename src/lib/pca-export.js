// Preview the actual allocated 45-column records, before CSV quoting.
export function preparePcaExport(rows, documentCount) {
  const summary = {documentCount, lineCount:rows.length, net:0, tax8:0, tax10:0, gross:0};
  for (const row of rows) {
    const gross = Number(row[24]), tax = Number(row[25]);
    summary.gross += gross;
    summary.net += gross - tax;
    if (row[22] === 'B6') summary.tax8 += tax;
    else if (row[22] === 'B5') summary.tax10 += tax;
    else throw new Error('PCA税区分を確認してください。');
  }
  return {summary, csv:rows.map(row => row.map(quoteCell).join(',')).join('\r\n') + (rows.length ? '\r\n' : '')};
}

function quoteCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
