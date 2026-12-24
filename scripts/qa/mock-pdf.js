export {calcTax} from '../../src/lib/money.js';
export async function generateAndDownloadPDF(doc) {
  window.__requests.push({p_action:'pdf',id:doc.id});
  if(window.__fixtures.failPdf) throw new Error('test PDF failure');
}
