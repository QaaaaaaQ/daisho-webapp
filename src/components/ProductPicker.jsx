import {useEffect,useMemo,useRef,useState} from 'react';
import {Command} from 'cmdk';
import {productChoices} from '../lib/sales-workspace.js';

const fmt=n=>Number(n).toLocaleString('ja-JP',{maximumFractionDigits:6});
export function ProductPicker({products, refs, customer, onChoose, onDismiss}) {
  const dialog=useRef(null);
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(50);
  const list=useMemo(()=>productChoices(products,refs,query),[products,refs,query]);
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    el.querySelector('input').focus();
    return ()=>el.close();
  },[]);
  return <dialog className="sales-pick" aria-label="商品を選択" ref={dialog}
    onCancel={e=>{e.preventDefault();onDismiss();}} onClick={e=>{if(e.target===e.currentTarget)onDismiss();}}>
    <div className="sales-pick-body">
      <header><div><strong>商品を選択</strong><small>{customer ? customer+' · 前回単価は参考表示' : '最近使用した商品を優先'}</small></div>
        <button type="button" className="workspace-button" onClick={onDismiss}>閉じる</button></header>
      <Command shouldFilter={false} label="商品候補" loop
        onKeyDownCapture={e=>{if(e.nativeEvent.isComposing||e.keyCode===229)e.stopPropagation();}}>
        <Command.Input className="workspace-input" aria-label="品名・コード・産地で検索" placeholder="品名・コード・産地・分類"
          value={query} onValueChange={value=>{setQuery(value);setLimit(50);}}/>
        <Command.List key={query} label="商品一覧">
          {!list.length&&<p role="status">該当する商品がありません。</p>}
          {list.slice(0,limit).map(p=>{
            const ref=refs.get(p.id), prev=ref?.previous;
            return <Command.Item key={p.id} value={String(p.id)} onSelect={()=>onChoose(p)}>
              <div><b>{p.name}</b><small>{[p.code,p.origin,p.category].filter(Boolean).join(' ／ ')}</small></div>
              <div className="sales-pick-price">
                <b>{p.price==null||p.price===''?'単価未設定':'¥'+fmt(p.price)}</b>
                <small className={Number(p.stock)<0?'history-warning':''}>在庫 {p.stock==null?'—':fmt(p.stock)} {p.unit}</small>
              </div>
              {ref?.count>0 && <span className="sales-pick-previous">この取引先で {ref.count}件
                {prev&&`　前回 ¥${fmt(prev.price)} / ${prev.unit}（${prev.included?'税込':'税抜'}・${prev.day}）`}</span>}
            </Command.Item>;
          })}
        </Command.List>
      </Command>
      <footer><small>{list.length}件 · 選択時は商品マスターの単価を使用</small>
        {list.length>limit&&<button type="button" className="workspace-button" onClick={()=>setLimit(n=>n+50)}>さらに表示</button>}</footer>
    </div>
  </dialog>;
}
