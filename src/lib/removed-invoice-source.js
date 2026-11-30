// Identify source deliveries whose line counts decreased during invoice editing.
export function removedInvoiceSources(originalItems=[],editedItems=[]) {
  const count=items=>{
    const result=new Map();
    for(const item of items)if(item?.sourceDocumentId)result.set(item.sourceDocumentId,(result.get(item.sourceDocumentId)||0)+1);
    return result;
  };
  const before=count(originalItems),after=count(editedItems);
  return [...before].filter(([id,n])=>(after.get(id)||0)<n).map(([id])=>id);
}
