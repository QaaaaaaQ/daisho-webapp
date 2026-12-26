// Rebuild each query so range/order parameters never accumulate across pages.
// Use the actual returned length: the API may enforce a lower limit than requested.
export async function readAll(label,query,pageSize=500) {
  const rows=[],seen=new Set();
  let expected;
  const incomplete=()=>new Error(label+'の件数が一致しません。最新データを再読込してください。');
  do {
    const {data,error,count}=await query().order('id').range(rows.length,rows.length+pageSize-1);
    if(error)throw new Error(label+'を取得できませんでした。'+error.message);
    if(!Number.isSafeInteger(count)||count<0||!Array.isArray(data))throw incomplete();
    if(expected===undefined)expected=count;
    if(count!==expected||rows.length+data.length>expected||(!data.length&&rows.length<expected))throw incomplete();
    for(const row of data){
      if(!row?.id||seen.has(row.id))throw incomplete();
      seen.add(row.id);
      rows.push(row);
    }
  } while(rows.length<expected);
  return rows;
}

// Read allocations separately: a nested array can be truncated independently.
export function joinAllocations(payments,allocations,actorId) {
  const byId=new Map(payments.map(p=>[p.id,{...p,payment_allocations:[]}]));
  for (const a of allocations) {
    const payment=byId.get(a.payment_id);
    if(!payment)throw new Error('入金と割当の取得範囲が一致しません。再読込してください。');
    payment.payment_allocations.push(actorId&&a.documents?.created_by!==actorId?{...a,documents:null}:a);
  }
  return [...byId.values()];
}
