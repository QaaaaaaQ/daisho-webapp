// Find new unlinked product rows without treating edited freight as a shipment.
export function unrecordedShipmentIndexes(originalItems=[],items=[]) {
  const key = item => JSON.stringify([item.productId||'',item.name||'',item.date||'',String(item.qty??''),item.unit||'']);
  const existing=new Map();
  for(const item of originalItems) {
    if(!item || item.sourceDocumentId || String(item.name||'').trim()==='送料')continue;
    const k=key(item);existing.set(k,(existing.get(k)||0)+1);
  }
  const added=[];
  items.forEach((item,index)=>{
    if(!item || item.sourceDocumentId || !String(item.name||'').trim() || String(item.name).trim()==='送料')return;
    const k=key(item),count=existing.get(k)||0;
    if(count)existing.set(k,count-1);else added.push(index);
  });
  return added;
}
