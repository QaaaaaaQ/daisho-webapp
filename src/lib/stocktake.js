export function countRow(product,input) {
  const book=Number(product.stock??0);
  const text=String(input??'').normalize('NFKC').trim();
  const actual=text===''?null:Number(text);
  const invalid=!!text && (!/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(text)||actual>1e9);
  return {id:product.id,code:product.code,name:product.name,origin:product.origin,unit:product.unit||'',
    book,actual,invalid,delta:invalid||actual===null?null:Number((actual-book).toFixed(9))};
}

export function countSheet(products,inputs) {
  return products.filter(p=>!p.archivedAt && p.name.trim()!=='送料').map(p=>countRow(p,inputs[p.id]))
    .sort((a,b)=>Number(b.book<0)-Number(a.book<0) ||
      (a.book<0?a.book-b.book:0) || (a.code||a.name).localeCompare(b.code||b.name,'ja',{numeric:true}));
}

export function retainCounts(previous,next,inputs,lots) {
  const old=new Map(previous.map(p=>[p.id,p]));
  return Object.fromEntries(next.filter(p=>{
    const a=old.get(p.id);
    return inputs[p.id] && a && !p.archivedAt && !lots.has(p.id) && a.name===p.name &&
      a.unit===p.unit && a.stock===p.stock && a.code===p.code && a.origin===p.origin;
  }).map(p=>[p.id,inputs[p.id]]));
}
