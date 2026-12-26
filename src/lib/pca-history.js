// One entry per download request. No CSV contents, document numbers or customer names.
const prefix=userId=>'daisho.pca.v1.'+encodeURIComponent(userId)+':';
const month=/^\d{4}-(0[1-9]|1[0-2])$/;
export async function csvDigest(csv) {
  const bytes=new TextEncoder().encode(csv);
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
}

export function readBatches(userId,storage=window.localStorage) {
  if(!userId)throw new Error('利用者を確認できません。');
  const start=prefix(userId);
  const records=[];
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(!key?.startsWith(start))continue;
    const b=JSON.parse(storage.getItem(key));
    if(!b?.id||key!==start+b.id||!['請求書','領収書'].includes(b.kind)||
      !month.test(b.from)||!month.test(b.to)||b.from>b.to||!Number.isFinite(Date.parse(b.time))||
      !/^[a-f0-9]{64}$/.test(b.digest)||![b.documentCount,b.lineCount,b.gross,b.skipped].every(Number.isSafeInteger))
      throw new Error('出力履歴の一部を読み込めません。');
    records.push(b);
  }
  return records.sort((a,b)=>b.time.localeCompare(a.time));
}

export function recordBatch(userId,batch,storage=window.localStorage) {
  if(!userId)throw new Error('利用者を確認できません。');
  const {id,kind,from,to,time,digest,documentCount,lineCount,gross,skipped}=batch;
  storage.setItem(prefix(userId)+id,JSON.stringify({id,kind,from,to,time,digest,documentCount,lineCount,gross,skipped}));
}

export function previousBatch(records,{kind,from,to,digest}) {
  const sameKind=records.filter(b=>b.kind===kind);
  const exact=sameKind.find(b=>b.digest===digest);
  if(exact)return {batch:exact,reason:'同じ内容のCSVを出力済みです。'};
  const overlap=sameKind.find(b=>b.from<=to&&b.to>=from);
  if(!overlap)return null;
  return {batch:overlap,reason:overlap.from===from&&overlap.to===to
    ?'同じ期間の出力履歴があります。CSVの内容は前回と異なります。'
    :'以前の出力期間と一部重複しています。'};
}
