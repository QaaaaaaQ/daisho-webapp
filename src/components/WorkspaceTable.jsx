import {toggleFilter} from '../lib/master-list.js';
import {useEffect,useRef,useState} from 'react';
import {WorkspaceButton} from '../design-system/components.jsx';
import {normalizeLayout,moveColumn,displayColumns} from '../lib/table-layout.js';

export function useSort(initial='') {
  const [order,setOrder]=useState({key:initial,direction:1});
  function sort(key) {
    setOrder(prev=>({key,direction:key && key===prev.key?-prev.direction:1}));
  }
  return {order,sort};
}

export function SortHeading({column,label,order,sort,className}) {
  const active=order.key===column;
  return <th className={className} role="columnheader" scope="col"
    aria-sort={active?(order.direction===1?'ascending':'descending'):undefined}>
    <button type="button" className="master-sort" onClick={()=>sort(column)}>
      {label}{active&&(order.direction===1?' ↑':' ↓')}
    </button>
  </th>;
}

export function SortPicker({label,columns,order,sort,standard=false}) {
  return <div className="product-mobile-sort">
    <select className="workspace-input" aria-label={label+'の並び替え'} value={order.key} onChange={e=>sort(e.target.value)}>
      {standard&&<option value="">標準</option>}
      {columns.map(([k,name])=><option key={k} value={k}>{name}</option>)}
    </select>
    <WorkspaceButton disabled={!order.key} onClick={()=>sort(order.key)}>{order.direction===1?'昇順 ↑':'降順 ↓'}</WorkspaceButton>
  </div>;
}

function LayoutDialog({layout,labels,onApply,onClose}) {
  const ref=useRef(null);
  const [draft,setDraft]=useState(layout);
  useEffect(()=>{
    const el=ref.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  const move=(key,index)=>setDraft(prev=>({...prev,order:moveColumn(prev.order,key,index)}));
  return <dialog className="column-editor" aria-label="表示列の設定" ref={ref} onCancel={onClose}>
    <header><strong>表示列の設定</strong><WorkspaceButton onClick={()=>setDraft(normalizeLayout(Object.entries(labels)))}>標準に戻す</WorkspaceButton></header>
    <label><input type="checkbox" checked={draft.pinned} onChange={e=>setDraft({...draft,pinned:e.target.checked})}/>{labels.name}を先頭に固定</label>
    <p>ドラッグまたは矢印で順序を変更できます。このブラウザーに保存します。</p>
    <div className="column-list">
      {draft.order.map((key,i)=>{
        const name=labels[key];
        return <div key={key} draggable onDragStart={e=>e.dataTransfer.setData('text/plain',key)}
          onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();move(e.dataTransfer.getData('text/plain'),i);}}>
          <label><input type="checkbox" disabled={key==='name'} checked={!draft.hidden.includes(key)}
            onChange={e=>setDraft({...draft,hidden:e.target.checked?draft.hidden.filter(k=>k!==key):[...draft.hidden,key]})}/>{name}</label>
          <select aria-label={name+'の列幅'} className="workspace-input" value={draft.widths[key]||0}
            onChange={e=>setDraft({...draft,widths:{...draft.widths,[key]:Number(e.target.value)}})}>
            <option value="0">自動幅</option>
            {[96,144,216,288].map(n=><option key={n} value={n}>{n}px</option>)}
          </select>
          <WorkspaceButton aria-label={name+'を上へ'} disabled={!i} onClick={()=>move(key,i-1)}>↑</WorkspaceButton>
          <WorkspaceButton aria-label={name+'を下へ'} disabled={i===draft.order.length-1} onClick={()=>move(key,i+1)}>↓</WorkspaceButton>
        </div>;
      })}
    </div>
    <footer><WorkspaceButton onClick={onClose}>キャンセル</WorkspaceButton>
      <WorkspaceButton variant="primary" onClick={()=>onApply(draft)}>適用</WorkspaceButton></footer>
  </dialog>;
}

// A compact card has a fixed reading order. Desktop preferences never remove mobile fields.
export function useMasterLayout(columns,scope,userId) {
  const storageKey='daisho.columns.v1:'+userId+':'+scope;
  const [editing,setEditing]=useState(false);
  const [temporary,setTemporary]=useState(false);
  const [layout,setLayout]=useState(()=>{
    try{return normalizeLayout(columns,JSON.parse(localStorage.getItem(storageKey)));}
    catch{return normalizeLayout(columns);}
  });
  const [mobile,setMobile]=useState(()=>window.matchMedia('(max-width:760px)').matches);
  useEffect(()=>{
    const mq=window.matchMedia('(max-width:760px)');
    const sync=()=>{setMobile(mq.matches);setEditing(false);};
    mq.addEventListener('change',sync);
    return ()=>mq.removeEventListener('change',sync);
  },[]);
  function apply(draft) {
    const next=normalizeLayout(columns,draft);
    setLayout(next);setEditing(false);
    try{localStorage.setItem(storageKey,JSON.stringify(next));setTemporary(false);}
    catch{setTemporary(true);}
  }
  const labels=Object.fromEntries(columns);
  const keys=mobile?Object.keys(labels):displayColumns(layout);
  const controls=!mobile&&<>
    <WorkspaceButton onClick={()=>setEditing(true)}>表示列</WorkspaceButton>
    {editing&&<LayoutDialog labels={labels} layout={layout} onClose={()=>setEditing(false)} onApply={apply}/>}
    {temporary&&<small role="status">保存できないため今回のみ適用します。</small>}
  </>;
  return {keys,labels,controls,pinned:!mobile&&layout.pinned,widths:mobile?{}:layout.widths};
}

export function MasterTable({layout,order,sort,rows,label,kind,renderCell,actions,empty}) {
  const {keys,labels,widths,pinned}=layout;
  return <div className="master-scroll">
    {!rows.length?<div className="history-empty" role="status">{empty}</div>:
      <table className={'master-table '+kind+'-table'+(pinned?' pin-name':'')} role="table" aria-label={label}>
        <colgroup>{keys.map(key=><col key={key} style={{width:widths[key]}}/>)}<col/></colgroup>
        <thead role="rowgroup"><tr role="row">
          {keys.map(key=><SortHeading key={key} column={key} label={labels[key]} order={order} sort={sort}/>)}
          <th role="columnheader" scope="col">操作</th>
        </tr></thead>
        <tbody role="rowgroup">
          {rows.map(row=><tr key={row.id} role="row" className={layout.expanded===row.id?'is-expanded':undefined}>
            {keys.map(key=>renderCell(row,key,labels[key]))}
            <td role="cell" className={kind+'-actions'}>{actions(row)}</td>
          </tr>)}
        </tbody>
      </table>}
  </div>;
}

export function CellFilter({active,value,onClick}) {
  return <button type="button" className="master-cell-filter" aria-pressed={active}
    title="この内容で絞り込み（再度選択して解除）" onClick={onClick}>{value==null||value===''?'—':value}</button>;
}

export function FilterChips({filters,labels,toggle}) {
  return Object.entries(filters).map(([key,value])=><WorkspaceButton className="master-chip" key={key}
    onClick={()=>toggle(key,value)}>{labels[key]}　{value||'未設定'} ×</WorkspaceButton>);
}

// Compare the displayed text exactly. Amounts and other numeric values are read-only.
export function useCellFilters(labels,read) {
  const [filters,setFilters]=useState({});
  const toggle=(key,value)=>setFilters(prev=>toggleFilter(prev,key,value));
  const matches=row=>Object.entries(filters).every(([k,v])=>String(read(row,k)??'')===v);
  function cell(row,key){
    const value=String(read(row,key)??'');
    if(!value||/^[+-]?[\d,]+(?:\.\d+)?$/.test(value.normalize('NFKC').trim()))return value||'—';
    return <CellFilter value={value} active={filters[key]===value}
      onClick={e=>{e.stopPropagation();toggle(key,value);}}/>;
  }
  return {filters,cell,matches,reset:()=>setFilters({}),chips:Object.keys(filters).length>0&&
    <div className="inline-filters"><FilterChips filters={filters} labels={labels} toggle={toggle}/></div>};
}
