// Store presentation settings only. Ignore retired columns and malformed values.
export function normalizeLayout(columns, saved) {
  const keys=columns.map(([key])=>key);
  const order=Array.isArray(saved?.order)?saved.order:[];
  const hidden=Array.isArray(saved?.hidden)?saved.hidden:[];
  return {
    order:[...new Set([...order.filter(k=>keys.includes(k)),...keys])],
    hidden:keys.filter(k=>k!=='name' && hidden.includes(k)),
    widths:Object.fromEntries(keys.filter(k=>[96,144,216,288].includes(saved?.widths?.[k])).map(k=>[k,saved.widths[k]])),
    pinned:saved?.pinned===true
  };
}

export function moveColumn(order,key,to) {
  if(!order.includes(key)||to<0||to>=order.length)return order;
  const result=order.filter(k=>k!==key);
  result.splice(to,0,key);
  return result;
}

export function displayColumns(layout) {
  const keys=layout.order.filter(key=>!layout.hidden.includes(key));
  return layout.pinned?moveColumn(keys,'name',0):keys;
}

export function sortDisplay(rows,order,value) {
  if(!order.key)return rows;
  const collator=new Intl.Collator('ja',{numeric:true});
  return [...rows].sort((a,b)=>{
    const x=value(a,order.key),y=value(b,order.key);
    const emptyX=x==null||x==='',emptyY=y==null||y==='';
    if(emptyX||emptyY)return Number(emptyX)-Number(emptyY);
    return (typeof x==='number' && typeof y==='number'?x-y:collator.compare(x,y))*order.direction;
  });
}
