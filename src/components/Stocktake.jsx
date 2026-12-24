import React,{useEffect,useRef,useState} from 'react';
import {countSheet,retainCounts} from '../lib/stocktake.js';
import './stocktake.css';

const fmt=value=>value==null?'—':value.toLocaleString('ja-JP',{maximumFractionDigits:9});
const signed=n=>(n>0?'+':'')+fmt(n);
const currentMonth=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit'}).format(new Date());
const stamp=value=>new Date(value).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',hour12:false});
const label=r=>[r.code,r.name,r.origin].filter(Boolean).join(' / ');

export default function Stocktake({db,setProducts,guard}) {
  const [month,setMonth]=useState(currentMonth);
  const [view,setView]=useState('count');
  const [products,setSnapshot]=useState([]);
  const [lots,setLots]=useState(new Set());
  const [inputs,setInputs]=useState({});
  const [batches,setBatches]=useState([]);
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('all');
  const [editing,setEditing]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [ready,setReady]=useState(false);
  const lock=useRef(false);
  const rows=countSheet(products,inputs);
  const entered=rows.filter(r=>r.actual!==null);
  const invalid=entered.filter(r=>r.invalid);
  const changes=entered.filter(r=>r.delta);
  const negatives=rows.filter(r=>r.book<0);
  const visible=rows.filter(r=>(filter==='all'||(filter==='negative'&&r.book<0)||
    (filter==='changed'&&(r.id===editing||r.invalid||r.delta))) && label(r).normalize('NFKC').toLowerCase().includes(query.normalize('NFKC').trim().toLowerCase()));

  useEffect(()=>{load();},[]);
  useEffect(()=>{
    guard.current=()=>!lock.current && (!entered.length || window.confirm('入力した棚卸内容を破棄して移動しますか？'));
    return ()=>{guard.current=null;};
  },[guard,entered.length]);
  useEffect(()=>{
    if(!entered.length)return;
    const warn=e=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[entered.length]);

  async function refresh(afterSave=false) {
    const [fresh,managed]=await Promise.all([db.getProducts(),db.getStocktakeLots()]);
    const kept=afterSave?{}:retainCounts(products,fresh,inputs,managed);
    const removed=entered.filter(r=>!(r.id in kept));
    if(!afterSave && removed.length) {
      setFilter('all');setQuery('');
      setError('在庫・商品情報が変わりました。再入力してください：'+removed.map(label).join('、'));
    }
    setSnapshot(fresh);setProducts(fresh);setLots(managed);setInputs(kept);setReady(true);
  }
  async function load(history=false,period=month) {
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try {
      if(history){setBatches([]);setBatches(await db.stocktakeHistory(period));}
      else await refresh();
    } catch(e){setError('取得できませんでした。'+e.message);}
    finally{lock.current=false;setBusy(false);}
  }
  async function apply() {
    if(lock.current||!ready||invalid.length||!changes.length)return;
    lock.current=true;setBusy(true);setError('');
    try {
      const result=await db.applyStocktake(month,changes.map(({id,name,unit,actual,book})=>({id,name,unit,actual,book})));
      setNotice(result.changes.length+'件の在庫を調整しました。調整履歴で確認できます。');
      setView('count');setReady(false);setInputs({});setFilter('all');setQuery('');
      try{await refresh(true);}catch{setSnapshot([]);setError('調整済みです。最新の在庫を再読込してください。');}
    } catch(e){setError(e.message+'　処理結果が不明な場合は調整履歴を確認してください。');}
    finally{lock.current=false;setBusy(false);}
  }
  const history=view==='history',review=view==='review';
  const list=review?changes:visible;
  return <section className="stocktake" aria-label="月末棚卸">
    <header className="take-bar">
      <button className="workspace-button" disabled={busy} aria-pressed={!history} onClick={()=>{setView('count');setError('');}}>棚卸入力</button>
      <button className="workspace-button" disabled={busy} aria-pressed={history} onClick={()=>{setView('history');load(true);}}>調整履歴</button>
      <input aria-label="棚卸月" className="workspace-input" type="month" value={month} disabled={busy||review||entered.length>0}
        onChange={e=>{if(e.target.value){setMonth(e.target.value);if(history)load(true,e.target.value);}}}/>
      {!review&&<button className="workspace-button" disabled={busy} onClick={()=>load(history)}>再読込</button>}
    </header>
    {notice&&<div role="status" className="take-ok">{notice}</div>}
    {error&&<div role="alert" className="take-error">{error}</div>}
    {busy&&<div role="status" className="take-tip">処理中…</div>}
    {history?<div className="take-scroll">
      {!busy&&!error&&!batches.length&&<p>この月の調整履歴はありません。</p>}
      {batches.map(b=><section key={b.id}>
        <h3>{stamp(b.at)} JST · {b.actor} · {b.changes.length}件</h3>
        {b.changes.map(r=><div key={r.id} className="take-log"><strong>{label(r)}</strong>
          <span>{fmt(r.book)} → {fmt(r.actual)} {r.unit}（{signed(r.delta)}）</span></div>)}
      </section>)}
    </div>:<>
      {review?<div className="take-tip"><strong>{month} の調整内容を確認</strong>　絞り込み外も含め、以下の全商品を実在庫に合わせます。</div>:
        <div className="take-bar">
          <input type="search" className="workspace-input" aria-label="商品検索" placeholder="商品名・コード・産地" value={query} onChange={e=>setQuery(e.target.value)}/>
          <select aria-label="表示対象" className="workspace-input" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="all">全商品（{rows.length}）</option>
            <option value="negative">マイナス在庫（{negatives.length}）</option>
            <option value="changed">差異・要確認（{changes.length+invalid.length}）</option>
          </select>
        </div>}
      {!review&&<div className="take-tip">現在の帳簿在庫と比較します。空欄は変更せず、在庫なしは 0 を入力してください。棚卸月は記録用です。</div>}
      <div className="take-scroll" key={view}>
        <div className="take-row take-head"><span>商品</span><span>帳簿在庫</span><span>実在庫</span><span>差異</span></div>
        {!busy&&ready&&!list.length&&<p>該当する商品がありません。</p>}
        {list.map(r=><div className="take-row" key={r.id}>
          <div className="take-name"><strong>{r.name}</strong><small>{[r.code,r.origin,r.unit].filter(Boolean).join(' · ')}</small></div>
          <span className={r.book<0?'take-negative':''}>{fmt(r.book)} {r.unit}</span>
          {review?<strong>{fmt(r.actual)} {r.unit}</strong>:lots.has(r.id)?<span>ロット管理</span>:
            <input className="workspace-input" aria-label={label(r)+' 実在庫'} aria-invalid={r.invalid} inputMode="decimal" placeholder="未入力"
              onFocus={()=>setEditing(r.id)} onBlur={()=>setEditing(null)}
              disabled={busy||!ready} value={inputs[r.id]??''} onChange={e=>{const value=e.target.value;setInputs(old=>({...old,[r.id]:value}));setNotice('');}}/>}
          <span className={r.invalid||r.delta<0?'take-negative':r.delta>0?'take-plus':''}>{r.invalid?'要確認':signed(r.delta)}</span>
        </div>)}
      </div>
      <footer className="take-bar">
        <span>{invalid.length?'要確認 '+invalid.length+'件（0以上・小数6桁まで）':'入力 '+entered.length+'件　差異 '+changes.length+'件'}</span>
        {review&&<button className="workspace-button" disabled={busy} onClick={()=>setView('count')}>戻る</button>}
        <button className="workspace-button is-primary" disabled={busy||!ready||!changes.length||!!invalid.length}
          onClick={review?apply:()=>{setView('review');setError('');}}>
          {review?changes.length+'件を一括調整':'差異を確認'}
        </button>
      </footer>
    </>}
  </section>;
}
