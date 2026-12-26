export {calcTax} from '../../src/lib/money.js';
export async function generateAndDownloadPDF(doc) {
  window.__requests.push({p_action:'pdf',id:doc.id});
  if(window.__fixtures.failPdf) throw new Error('test PDF failure');
}
export async function createPdfForDocuments(docs) {
  if(window.__fixtures.failPdf) throw new Error('test batch PDF failure');
  return {save:name=>window.__requests.push({p_action:'batchPdf',name,ids:docs.map(d=>d.id)})};
}
