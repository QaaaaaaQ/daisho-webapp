import {useState, useRef} from 'react';
import {isBillable, documentStatus} from '../lib/workflow-client.js';
import { WorkspaceBadge, WorkspaceButton, WorkspaceEmpty, WorkspaceIcon, WorkspaceSection } from '../design-system/components.jsx';

const button={padding:'10px 14px',border:'1px solid #cbd5e1',borderRadius:8,background:'#fff',cursor:'pointer',font:'inherit'};

export function HomeDashboard({ history = [], products = [], onNavigate, loading, loadError }) {
  const active = history.filter(doc=>!doc.voidedAt&&!doc.convertedTo);
  const priorities = [
    { label:'未請求の納品書', total:active.filter(isBillable).length, tab:'history', filter:'billable', icon:'history' },
    { label:'マイナス在庫', total:products.filter(p=>Number(p.stock)<0).length, tab:'products', filter:'negative', icon:'products' },
    { label:'在庫状態要確認', total:active.filter(doc=>doc.stockManaged==null).length, tab:'history', filter:'review', icon:'check' },
  ];
  const date = new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'long',day:'numeric',weekday:'short'}).format(new Date());

  return <section className="workspace-page home-workspace" aria-label="今日の業務" aria-busy={loading}>
    <WorkspaceSection title="確認すること" actions={<time className="home-workspace-date">{date}</time>}>
      <ul className="home-priorities">
        {priorities.map(priority=><li key={priority.filter}>
          <button type="button" className="home-priority" onClick={()=>onNavigate(priority.tab,priority.filter)}>
            <WorkspaceIcon name={priority.icon}/>
            <span>{priority.label}</span>
            <strong>{loading||loadError?'—':priority.total}<span>件</span></strong>
            <WorkspaceIcon name="arrow"/>
          </button>
        </li>)}
      </ul>
    </WorkspaceSection>
    <div className="home-workspace-columns">
      <WorkspaceSection title="最近の書類" actions={<WorkspaceButton onClick={()=>onNavigate('history')}>履歴をすべて見る</WorkspaceButton>}>
        {history.length>0?<ul className="home-document-list">
          {history.slice(0,8).map(doc=><li key={doc.id}>
            <WorkspaceBadge>{doc.docType}</WorkspaceBadge>
            <div className="home-document-name">
              <strong>{doc.customer||'取引先未設定'}</strong>
              <span>{doc.docNo}</span>
            </div>
            <div className="home-document-meta"><time dateTime={doc.date}>{doc.date}</time><span>{documentStatus(doc)}</span></div>
          </li>)}
        </ul>:<WorkspaceEmpty>{loading?'最近の書類を読み込み中…':loadError?'最近の書類を取得できませんでした。':'まだ書類はありません。'}</WorkspaceEmpty>}
      </WorkspaceSection>
      <WorkspaceSection title="クイック操作">
        <div className="home-quick-actions">
          <WorkspaceButton variant="primary" onClick={()=>onNavigate('chat')}><WorkspaceIcon name="chat"/>販売・書類作成</WorkspaceButton>
          <WorkspaceButton onClick={()=>onNavigate('products')}><WorkspaceIcon name="products"/>在庫・入出庫</WorkspaceButton>
        </div>
        <p className="workspace-secondary-copy">在庫状態が未確認の旧書類は、入出庫履歴と照合してください。</p>
      </WorkspaceSection>
    </div>
  </section>;
}
export function ShipmentChoice({doc,onChange,onModeChange}){
 const [expanded,setExpanded]=useState(false);
 if(!['\u7d0d\u54c1\u66f8','\u8acb\u6c42\u66f8'].includes(doc.docType))return null;
 const managed=doc.stockManaged ?? doc.docType==='\u7d0d\u54c1\u66f8';
 const mode=doc.inventoryMode || (managed?'ship':'none');
 const summary=mode==='reserve'?'受注確定後に予約':managed?'登録と同時に出庫':'在庫を動かさない';
 return <div className={`sales-shipment${expanded?' is-expanded':''}`}>
  <button type="button" className="workspace-button sales-shipment-toggle" aria-expanded={expanded}
   onClick={()=>setExpanded(open=>!open)}>在庫処理 <strong>{summary}</strong></button>
  <div className="sales-shipment-options" style={{padding:10,background:'#eff6ff',borderRadius:6,fontSize:12,marginBottom:12}}>
  <label style={{display:'block'}}><input type="radio" name="inventory-mode" disabled={Boolean(doc.id)} checked={mode==='ship'&&managed} onChange={()=>{onChange(true);onModeChange?.('ship');}}/>{'\u3053\u306e\u767b\u9332\u3068\u540c\u6642\u306b\u51fa\u5eab\u3092\u53cd\u6620\u3059\u308b'}</label>
  {doc.docType==='\u7d0d\u54c1\u66f8'&&<label style={{display:'block',marginTop:5}}><input type="radio" name="inventory-mode" disabled={Boolean(doc.id)} checked={mode==='reserve'} onChange={()=>{onChange(false);onModeChange?.('reserve');}}/>{'\u53d7\u6ce8\u78ba\u5b9a\u3067\u5728\u5eab\u4e88\u7d04\u3057\u3001\u5f8c\u65e5\u51fa\u8377\u3059\u308b'}</label>}
  <label style={{display:'block',marginTop:5}}><input type="radio" name="inventory-mode" disabled={Boolean(doc.id)} checked={mode==='none'&&!managed} onChange={()=>{onChange(false);onModeChange?.('none');}}/>{'\u5728\u5eab\u3092\u52d5\u304b\u3055\u306a\u3044'}</label>
  <div style={{marginTop:5,color:'#475569'}}>{'\u4e88\u7d04\u51e6\u7406\u306f\u5009\u5eab\u3068\u30ed\u30c3\u30c8\u306e\u5b9f\u5728\u5eab\u3092\u78ba\u8a8d\u3057\u307e\u3059\u3002\u898b\u7a4d\u66f8\u3084\u307e\u3068\u3081\u8acb\u6c42\u306f\u5728\u5eab\u3092\u52d5\u304b\u3057\u307e\u305b\u3093\u3002'}</div>
  </div>
 </div>;
}
export function VoidDocumentModal({doc,onClose,onSubmit}){
 const [reason,setReason]=useState(''),[reverse,setReverse]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 const submit=async()=>{
  if(lock.current||!reason.trim())return;lock.current=true;setBusy(true);setError('');
  try{await onSubmit(reason.trim(),reverse);onClose();}catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}
 };
 return <div role="dialog" aria-modal="true" aria-label="\u66f8\u985e\u53d6\u6d88" style={{position:'fixed',inset:0,zIndex:400,background:'#0008',display:'grid',placeItems:'center',padding:20}}>
  <div style={{maxWidth:520,width:'100%',padding:24,background:'#fff',borderRadius:12,boxSizing:'border-box'}}>
   <h3 style={{marginTop:0}}>{'\u66f8\u985e\u306e\u53d6\u6d88'} / {doc.docNo}</h3>
   <p style={{fontSize:13,color:'#475569'}}>{'\u66f8\u985e\u3068\u64cd\u4f5c\u5c65\u6b74\u3092\u6b8b\u3057\u307e\u3059\u3002\u901a\u5e38\u306e\u53d6\u6d88\u3067\u306f\u5728\u5eab\u306f\u623b\u308a\u307e\u305b\u3093\u3002'}</p>
   <label style={{display:'block',fontSize:12}}>{'\u53d6\u6d88\u7406\u7531\uff08\u5fc5\u9808\uff09'}<textarea autoFocus rows={3} value={reason} onChange={e=>setReason(e.target.value)} style={{width:'100%',boxSizing:'border-box',marginTop:6,padding:8}}/></label>
   {doc.stockManaged===true&&!doc.sourceIds?.length&&<label style={{display:'block',margin:'16px 0',fontSize:12}}><input type="checkbox" checked={reverse} onChange={e=>setReverse(e.target.checked)}/>{'\u672a\u51fa\u8377\u306e\u8aa4\u767b\u9332\u306e\u305f\u3081\u3001\u8a18\u9332\u6e08\u307f\u306e\u51fa\u5eab\u3092\u623b\u3059\uff08\u5b9f\u969b\u306e\u8fd4\u54c1\u306f\u5225\u9014\u5165\u5eab\uff09'}</label>}
   {error&&<p role="alert" style={{color:'#b91c1c',fontSize:12}}>{error}</p>}
   <div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:16}}><button style={button} disabled={busy} onClick={onClose}>{'\u3084\u3081\u308b'}</button><button style={{...button,background:'#b91c1c',color:'#fff'}} disabled={busy||!reason.trim()} onClick={submit}>{busy?'\u51e6\u7406\u4e2d...':'\u53d6\u6d88\u3092\u78ba\u5b9a'}</button></div>
  </div>
 </div>;
}
