import {useMemo,useRef,useState} from 'react';
import {db,getStockLogs,receiveStock} from '../lib/supabase.js';
import {filterProducts,masterSearch,productMargin,sortMaster,toggleFilter} from '../lib/master-list.js';
import {WorkspaceButton,WorkspaceNotice} from '../design-system/components.jsx';
import {Btn,Field,Modal,INP,SEL} from './FormControls.jsx';
import {useSort,SortPicker,useMasterLayout,MasterTable,CellFilter,FilterChips} from './WorkspaceTable.jsx';
import {TaskNotice} from './TaskNotice.jsx';

const fm=n=>Number(n||0).toLocaleString('ja-JP');

export function ProductsView({ layoutUserId,products, setProducts, user, role, initialNegative=false, initialPending=false }) {
  const [m, setM] = useState(null);
  const [f, setF] = useState({});
  const [logs, setLogs] = useState([]);
  const [statusLogs,setStatusLogs]=useState([]);
  const [deletedHistory,setDeletedHistory]=useState([]);
  const [logProduct, setLogProduct] = useState(null);
  const [onlyNegative,setOnlyNegative]=useState(initialNegative);
  const [pendingOnly,setPendingOnly]=useState(initialPending);
  const {order,sort}=useSort("code");
  const [query,setQuery]=useState('');
  const [filters,setFilters]=useState({});
  const [stockMessage,setStockMessage]=useState(null);
  const [expandedProduct, setExpandedProduct] = useState(null);
  const columns = [
    ["code","コード"],["category","分類"],["name","商品名"],["origin","産地"],["unit","単位"],
    ["purchasePrice","仕入単価"],["price","販売単価"],["margin","利益率"],["taxRate","税率"],["stock","在庫"],
  ];
  const layout=useMasterLayout(columns,"products",layoutUserId);
  const [receiving, setReceiving] = useState({ qty:"", supplier:"", note:"" });
  const [adjustQty, setAdjustQty] = useState("");
  const [adjustReason,setAdjustReason]=useState("");
  const [stockBusy,setStockBusy]=useState(false);
  const [showArchived,setShowArchived]=useState(false);
  const [statusBusy,setStatusBusy]=useState(false);
  const [notice,setNotice]=useState(null);
  const [formError,setFormError]=useState("");
  const masterLock=useRef(false);
  const stale=Boolean(notice?.locked);
  const failure=(text,error)=>setNotice({tone:"error",text,detail:error?.message});
  async function refreshProducts(text) {
    try {
      setProducts(await db.getProducts());
      setNotice({tone:"success",text});
    } catch(error) {
      setNotice({tone:"warning",text:"変更は保存済みです。再登録せず、一覧を再読込してください。",detail:error.message,locked:true});
    }
  }
  const stockLock=useRef(false);
  const categories = [...new Set(products.map(p=>p.category).filter(Boolean))].sort();
  const upd = (k,v) => setF(x=>({...x,[k]:v}));
  const updR = (k,v) => setReceiving(x=>({...x,[k]:v}));
  const selectCell = (key,value) => setFilters(prev=>toggleFilter(prev,key,value));
  function productCell(product,key,label) {
    const raw=product[key];
    const value=raw==null||raw===""?"—":fm(raw);
    const margin=productMargin(product);
    let tone="",content;
    if(key==="stock"){
      tone=Number(raw)<0?"metric is-negative":"metric";
      content=<>{value}<span className="product-stock-unit"> {product.unit}</span></>;
    }else if(key==="price"||key==="purchasePrice"){
      tone="metric";
      content=value==="—"?value:value+"円";
    }else if(key==="margin"){
      tone="metric "+(margin===null?"":margin<0?"is-negative":margin>=20?"is-profit":"is-low-margin");
      content=margin===null?"—":margin+"%";
    }else{
      content=<CellFilter value={key==="taxRate"&&raw!=null?raw+"%":raw}
        active={filters[key]===String(raw??"")} onClick={()=>selectCell(key,raw)}/>;
    }
    return <td key={key} role="cell" data-label={label} className={`product-cell product-${key} ${tone}`}>{content}</td>;
  }
  const filtered = useMemo(()=>filterProducts(products,{query,filters,onlyNegative,showArchived,pendingOnly}),
    [products,query,filters,onlyNegative,showArchived,pendingOnly]);
  const sorted = useMemo(()=>sortMaster(filtered,order.key,order.direction),[filtered,order]);
  const open = (p) => { setFormError("");setF(p||{ name:"", code:"", category:"", origin:"", unit:"kg", price:"", purchasePrice:"", taxRate:8, caseQty:"", qtyPerCase:"", stock:0, note:"" }); setM("edit"); };
  const openLogs = async p => {
    if(stockLock.current)return;
    stockLock.current=true;setStockBusy(true);
    try {
      const [stockEvents,statusEvents]=await Promise.all([
        getStockLogs(p.id),role==='admin'?db.getProductStatusAudit(p.id):Promise.resolve([]),
      ]);
      setStockMessage(null);setReceiving({qty:"",supplier:"",note:""});
      setAdjustQty("");setAdjustReason("");setLogProduct(p);
      setLogs(stockEvents);setStatusLogs(statusEvents);setM("logs");
    } catch(e) { failure("在庫履歴を取得できませんでした。",e); }
    finally { stockLock.current=false;setStockBusy(false); }
  };
  const save = async () => {
    if(masterLock.current||statusBusy||stale)return;
    if (!f.name?.trim()) { setFormError("商品名は必須です"); return; }
    masterLock.current=true;setStatusBusy(true);setFormError("");
    try {
      await db.saveProduct(f);
      setM(null);
      await refreshProducts("商品情報を保存しました。");
    } catch(error) { setFormError("商品を保存できませんでした。 "+error.message); }
    finally {masterLock.current=false;setStatusBusy(false);}
  };
  const reviewProduct = async product => {
    if(statusBusy)return;
    if(!window.confirm(`${product.name} の商品情報を確認済みにします。現在庫は ${product.stock} ${product.unit||''} です。在庫数は変更されません。よろしいですか？`))return;
    try { setStatusBusy(true); await db.reviewPendingProduct(product.id); await refreshProducts("商品を確認済みにしました。"); }
    catch(e) { failure("商品を確認できませんでした。",e); } finally { setStatusBusy(false); }
  };
  const changeStatus = async (product,archive) => {
    if(statusBusy)return;
    const reason=window.prompt(archive?'停用する理由を入力してください':'再開する理由を入力してください');
    if(reason===null)return;
    if(!reason.trim()){failure('理由を入力してください');return;}
    if(!window.confirm(`${product.name} を${archive?'停用':'再開'}します。現在庫 ${product.stock} ${product.unit||''} は変更されず、在庫・取引履歴も残ります。よろしいですか？`))return;
    try {setStatusBusy(true);await db.setProductArchived(product.id,archive,reason.trim(),Number(product.stock));await refreshProducts(archive?"商品を停用しました。":"商品を再開しました。");}
    catch(e) { failure("商品状態を変更できませんでした。",e); } finally {setStatusBusy(false);}
  };
  const deleteProduct = async product => {
    if(statusBusy)return;
    const reason=window.prompt('削除する理由を入力してください。削除は取り消せません。');
    if(reason===null)return;
    if(!reason.trim()){failure('削除理由を入力してください');return;}
    if(!window.confirm(`${product.name}（コード: ${product.code||'なし'}）を完全に削除します。\nこの商品の在庫 ${product.stock} ${product.unit||''} は商品一覧と在庫合計からなくなります。\n削除履歴と入出庫履歴は保存されます。よろしいですか？`))return;
    try {setStatusBusy(true);await db.deleteMisregisteredProduct(product.id,Number(product.stock),reason.trim());setProducts(current=>current.filter(p=>p.id!==product.id));await refreshProducts("商品を削除しました。");}
    catch(e){failure("商品を削除できませんでした。",e);}finally{setStatusBusy(false);}
  };
  const openDeletedHistory=async()=>{try{setDeletedHistory(await db.getDeletedProductHistory());setM('deletedHistory');}catch(e){failure("削除履歴を取得できません。",e);}};
  const refreshStock = async (id, label) => {
    try {
      const [prods,events] = await Promise.all([db.getProducts(), getStockLogs(id)]);
      const updated = prods.find(p=>p.id===id);
      if (!updated) throw new Error("対象商品が見つかりません。");
      setProducts(prods); setLogProduct(updated); setLogs(events);
      setStockMessage({tone:"success",text:label+"しました。"});
    } catch(e) {
      setStockMessage({tone:"warning",label,text:label+"しました。再登録せず、在庫と履歴を再読込してください。 "+e.message});
    }
  };
  const changeStock = async action => {
    if(stockLock.current || !logProduct || (stockMessage?.label && action!=="refresh"))return;
    stockLock.current=true; setStockBusy(true);
    try {
      const {id,name}=logProduct;
      if(action==="refresh")return await refreshStock(id,stockMessage.label);
      const receive=action==="receive";
      const label=receive?"入庫を登録":"在庫を調整";
      const qty=Number(receive?receiving.qty:adjustQty);
      if(!Number.isFinite(qty) || (receive?qty<=0:!qty) || (!receive&&!adjustReason.trim())){
        setStockMessage({tone:"error",text:receive?"入庫数量は0より大きくしてください。":"調整数量と理由を入力してください。"});
        return;
      }
      let stock;
      try {
        stock=receive ? await receiveStock(id,name,qty,receiving.supplier,receiving.note,user?.id)
                      : await db.updateStock(id,qty,adjustReason);
      } catch(e) {
        setStockMessage({tone:"error",text:e.message+"　結果が不明な場合は履歴を確認してください。"});
        return;
      }
      if(receive)setReceiving({qty:"",supplier:"",note:""});
      else {setAdjustQty("");setAdjustReason("");}
      setLogProduct(prev=>({...prev,stock}));
      setProducts(prev=>prev.map(p=>p.id===id?{...p,stock}:p));
      await refreshStock(id,label);
    } finally { stockLock.current=false; setStockBusy(false); }
  };
  return <section className="master-view" aria-label="商品マスター一覧">
    <TaskNotice notice={notice} clear={setNotice}>
      {stale&&<WorkspaceButton disabled={statusBusy} onClick={async()=>{
        setStatusBusy(true);try{await refreshProducts("一覧を更新しました。");}finally{setStatusBusy(false);}
      }}>{statusBusy?"読込中…":"一覧を再読込"}</WorkspaceButton>}
    </TaskNotice>
    <div className="master-toolbar">
      <span className="master-count">{filtered.length}件表示 <span>／ 全{products.length}件</span></span>
      <input type="search" className="workspace-input master-search" aria-label="商品を検索" placeholder="商品名・コード・産地・分類" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select className="workspace-input" aria-label="商品分類" value={filters.category??"全て"} onChange={e=>{
        const value=e.target.value;
        setFilters(prev=>{const next={...prev};if(value==="全て")delete next.category;else next.category=value;return next;});
      }}>
        <option>全て</option>
        {filters.category===""&&<option value="">未設定</option>}
        {categories.map(category=><option key={category}>{category}</option>)}
      </select>
      <SortPicker label="商品" columns={columns} order={order} sort={sort}/>
      {layout.controls}
      <div className="master-toolbar-actions">
        {role==='admin'&&<button type="button" className="workspace-button" disabled={statusBusy||stale} onClick={openDeletedHistory}>削除履歴</button>}
        <button type="button" className="workspace-button is-primary" disabled={statusBusy||stale} onClick={()=>open(null)}>新規登録</button>
      </div>
    </div>
    <div className="master-filter-row">
      <label><input type="checkbox" checked={onlyNegative} onChange={e=>setOnlyNegative(e.target.checked)}/>マイナス在庫のみ</label>
      <label><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/>停用商品を表示</label>
      {role==='admin'&&<label><input type="checkbox" checked={pendingOnly} onChange={e=>setPendingOnly(e.target.checked)}/>要確認商品のみ</label>}
      <FilterChips labels={layout.labels} filters={filters} toggle={selectCell}/>
      {(query||onlyNegative||showArchived||pendingOnly||Object.keys(filters).length>0)&&<WorkspaceButton
        onClick={()=>{setQuery("");setFilters({});setOnlyNegative(false);setShowArchived(false);setPendingOnly(false);}}>すべて解除</WorkspaceButton>}
    </div>
    {products.some(p=>p.archivedAt&&Number(p.stock)!==0)&&<WorkspaceNotice tone="warning">停用商品にも在庫が残っています。「停用商品を表示」で確認してください。</WorkspaceNotice>}
    {products.some(p=>p.pendingReview)&&<WorkspaceNotice tone="warning">自動登録された商品 {products.filter(p=>p.pendingReview).length} 件は管理者の確認が必要です。</WorkspaceNotice>}
    <MasterTable kind="product" label="商品一覧" rows={sorted} order={order} sort={sort}
      layout={{...layout,expanded:expandedProduct}} renderCell={productCell}
      empty={products.length?"該当する商品がありません。":"商品はまだ登録されていません。"}
      actions={product=>{
        const expanded=expandedProduct===product.id;
        return <>
                <button type="button" className="workspace-button product-expand" aria-expanded={expanded}
                  aria-label={`${product.code||product.name} の詳細・操作`} onClick={()=>setExpandedProduct(expanded?null:product.id)}>
                  {expanded?"詳細を閉じる":"詳細"}
                </button>
                <div className="master-row-actions">
                  <button type="button" className="workspace-button" disabled={statusBusy||stale||stockBusy} onClick={()=>openLogs(product)}>履歴・入庫</button>
                  <button type="button" className="workspace-button" disabled={statusBusy||stale} onClick={()=>open(product)}>編集</button>
                  {product.pendingReview&&<span className="history-warning">要確認</span>}
                  {product.pendingReview&&role==='admin'&&<button type="button" className="workspace-button" disabled={statusBusy||stale} onClick={()=>reviewProduct(product)}>確認完了</button>}
                  {product.archivedAt&&<span>停用済み</span>}
                  {role==='admin'&&<button type="button" className="workspace-button" disabled={statusBusy||stale} onClick={()=>changeStatus(product,!product.archivedAt)}>{product.archivedAt?'再開':'停用'}</button>}
                  {role==='admin'&&<button type="button" className="workspace-button is-danger" disabled={statusBusy||stale} onClick={()=>deleteProduct(product)}>削除</button>}
                </div>
                {!expanded&&(product.archivedAt||product.pendingReview)&&<span className="product-compact-status history-warning">{product.archivedAt?'停用済み':'要確認'}</span>}
        </>;
      }}/>
    {m==='deletedHistory'&&<Modal title="削除した商品の履歴" onClose={()=>setM(null)} maxW={640}>
      <p>最新100件を表示します。</p>{deletedHistory.length===0&&<p>削除履歴はありません。</p>}
      {deletedHistory.map(d=><div key={d.product_id} style={{borderBottom:'1px solid #e5e7eb',padding:'10px 0',fontSize:12}}><strong>{d.product_name}（{d.product_code||'コードなし'}）</strong><div>{new Date(d.deleted_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} · {d.actor_email} · {d.reason}</div><div>削除時の在庫: {d.stock} {d.unit}</div><div>保存された入出庫履歴</div>{d.stock_events.map(e=><div key={e.id}>{new Date(e.created_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} · {e.change} {d.unit} · {e.actor_email||'担当不明'} · {e.reason}</div>)}{d.status_events.map(e=><div key={e.id}>{new Date(e.created_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} · {e.archived?'停用':'再開'} · {e.actor_email} · {e.reason}</div>)}</div>)}
    </Modal>}
    {m==="logs"&&logProduct&&<Modal title={"📦 履歴・入庫: " + logProduct.name} onClose={()=>{if(!stockLock.current)setM(null);}} maxW={540}>
      {stockMessage&&<WorkspaceNotice tone={stockMessage.tone}>
        <span>{stockMessage.text}</span>
        {stockMessage.label&&<WorkspaceButton disabled={stockBusy} onClick={()=>changeStock("refresh")}>再読込</WorkspaceButton>}
      </WorkspaceNotice>}
      {role==='admin'&&statusLogs.length>0&&<div style={{fontSize:12,marginBottom:12}}><strong>停用・再開履歴</strong>{statusLogs.map((event,i)=><div key={i} style={{padding:'4px 0'}}>{new Date(event.created_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} · {event.archived?'停用':'再開'} · {event.actor_email} · {event.reason} · 在庫 {event.stock_at_change} {logProduct.unit}</div>)}</div>}
      <div style={{ marginBottom:12, display:"flex", justifyContent:"space-between" }}>
        <span style={{ fontSize:14 }}>{"現在庫: "}<strong style={{ fontSize:18, color:Number(logProduct.stock)<0?"#dc2626":"#111" }}>{fm(logProduct.stock) + " " + logProduct.unit}</strong></span>
      </div>
      <div style={{ background:"#f0fdf4", border:"1px solid #86efac", borderRadius:8, padding:12, marginBottom:14 }}>
        <div style={{ fontWeight:500, fontSize:13, marginBottom:8 }}>📥 入庫登録</div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:8 }}>
          <Field label="入庫数量 *"><input disabled={stockBusy} style={INP} type="number" value={receiving.qty} onChange={e=>updR("qty",e.target.value)} placeholder="例: 50"/></Field>
          <Field label="仕入先"><input disabled={stockBusy} style={INP} value={receiving.supplier} onChange={e=>updR("supplier",e.target.value)} placeholder="〇〇水産"/></Field>
        </div>
        <Field label="備考"><input disabled={stockBusy} style={INP} value={receiving.note} onChange={e=>updR("note",e.target.value)} placeholder="任意"/></Field>
        <Btn variant="green" disabled={stockBusy||!!stockMessage?.label} onClick={()=>changeStock("receive")} style={{ marginTop:8 }}>✅ 入庫確定</Btn>
      </div>
      <div style={{ fontWeight:500, fontSize:12, color:"#6b7280", marginBottom:6 }}>入出庫履歴</div>
      <div style={{ maxHeight:260, overflowY:"auto", border:"1px solid #f0f0f0", borderRadius:6 }}>
        {logs.length===0&&<div style={{ textAlign:"center", padding:20, color:"#9ca3af", fontSize:13 }}>履歴がありません</div>}
        {logs.map((log,i)=><div key={i} style={{ display:"flex", justifyContent:"space-between", padding:"7px 10px", borderBottom:"1px solid #f9f9f9", fontSize:12 }}>
          <div>
            <span style={{ color:log.change<0?"#dc2626":"#16a34a", fontWeight:600 }}>{(log.change>0?"+":"") + log.change + " " + logProduct.unit}</span>
            <span style={{ color:"#9ca3af", marginLeft:8 }}>{log.reason}</span>
          </div>
          <span style={{ color:"#9ca3af" }}>{log.created_at?.slice(0,16).replace("T"," ")}</span>
        </div>)}
      </div>
      <div style={{ marginTop:10 }}>
        <Field label="手動調整（±数量）">
          <div style={{ display:"flex", gap:8 }}>
            <input disabled={stockBusy} aria-label="調整理由" style={{...INP,flex:1}} value={adjustReason} onChange={e=>setAdjustReason(e.target.value)} placeholder="調整理由（必須）"/>
            <input disabled={stockBusy} id="adj-qty" type="number" value={adjustQty} onChange={e=>setAdjustQty(e.target.value)} placeholder="例: -5 または +10" style={{ ...INP, flex:1 }}/>
            <Btn small variant="primary" disabled={stockBusy||!!stockMessage?.label} onClick={()=>changeStock("adjust")}>調整</Btn>
          </div>
        </Field>
      </div>
    </Modal>}
    {m==="edit"&&<Modal title={f.id?"商品編集":"商品登録"} onClose={()=>{if(!statusBusy)setM(null);}}>
      {formError&&<WorkspaceNotice tone="error">{formError}</WorkspaceNotice>}
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
        <Field label="商品コード"><input style={INP} value={f.code||""} onChange={e=>upd("code",e.target.value)} placeholder="FG-001"/></Field>
        <Field label="分類">
          <input style={INP} list="product-category-list" value={f.category||""} onChange={e=>upd("category",e.target.value)} placeholder="ふぐ類 / アワビ など"/>
          <datalist id="product-category-list">{[...new Set([...categories,"ふぐ類","赤貝","サザエ","蛤","アサリ","アワビ","ホタテ","蟹類","あんこう","うなぎ"])].map(c=><option key={c} value={c}/>)}</datalist>
        </Field>
        <Field label="商品名 *"><input style={INP} value={f.name||""} onChange={e=>upd("name",e.target.value)} placeholder="韓国産養殖活アワビ"/></Field>
        <Field label="産地"><input style={INP} value={f.origin||""} onChange={e=>upd("origin",e.target.value)} placeholder="韓国産"/></Field>
        <Field label="単位"><input style={INP} value={f.unit||""} onChange={e=>upd("unit",e.target.value)} placeholder="kg"/></Field>
        <Field label="仕入単価（円）"><input style={INP} type="number" value={f.purchasePrice||""} onChange={e=>upd("purchasePrice",e.target.value)}/></Field>
        <Field label="販売単価（円）"><input style={INP} type="number" value={f.price||""} onChange={e=>upd("price",e.target.value)}/></Field>
        <Field label="税率"><select style={SEL} value={f.taxRate||8} onChange={e=>upd("taxRate",Number(e.target.value))}><option value={8}>8%（軽減税率）</option><option value={10}>10%（標準税率）</option></select></Field>
        <Field label="ケース入数"><input style={INP} type="number" value={f.qtyPerCase||""} onChange={e=>upd("qtyPerCase",e.target.value)}/></Field>
        <Field label="現在庫（在庫操作から変更）"><input style={{ ...INP, background:"#f3f4f6" }} type="number" value={f.stock||0} readOnly/></Field>
      </div>
      <Field label="備考"><input style={{ ...INP, marginTop:4 }} value={f.note||""} onChange={e=>upd("note",e.target.value)}/></Field>
      <div style={{ display:"flex", gap:8, marginTop:14, justifyContent:"flex-end" }}>
        <Btn disabled={statusBusy} onClick={()=>setM(null)}>キャンセル</Btn>
        <WorkspaceButton variant="primary" disabled={statusBusy} onClick={save}>{statusBusy?"保存中…":"保存"}</WorkspaceButton>
      </div>
    </Modal>}
  </section>;
}

export function CustomersView({ userId,customers, setCustomers, initialMissing=false }) {
  const [query,setQuery]=useState("");
  const [missingCode,setMissingCode]=useState(initialMissing);
  const {order,sort}=useSort();
  const [filters,setFilters]=useState({});
  const selectCell=(key,value)=>setFilters(prev=>toggleFilter(prev,key,value));
  const customerColumns=[["code","コード"],["name","顧客名"],["addr","住所"],["contact","担当者"],["tel","電話"]];
  const layout=useMasterLayout(customerColumns,"customers",userId);
  const visible=useMemo(()=>{
    const matches=masterSearch(query,["name","code","addr","contact","tel"]);
    const filtered=customers.filter(c=>(!missingCode||!String(c.code??"").trim())&&matches(c)
      &&Object.entries(filters).every(([key,value])=>String(c[key]??"")===value));
    return order.key ? sortMaster(filtered,order.key,order.direction) : filtered;
  },[customers,query,missingCode,order,filters]);
  const [m, setM] = useState(null);
  const [f, setF] = useState({});
  const [notice,setNotice] = useState(null);
  const [formError,setFormError] = useState("");
  const [saving,setSaving] = useState(false);
  const customerLock=useRef(false);
  const stale=Boolean(notice?.locked);
  const reload=async()=>{
    try{
      setCustomers(await db.getCustomers());
      setNotice({tone:"success",text:"顧客情報を保存しました。"});
    }catch(error){
      setNotice({tone:"warning",text:"顧客情報は保存済みです。再登録せず、一覧を再読込してください。",locked:true,detail:error.message});
    }
  };
  const upd = (k,v) => setF(x=>({...x,[k]:v}));
  const open = (c) => { setFormError("");setF(c||{ name:"", code:"", addr:"", contact:"", tel:"", bank:"", dueDays:30, note:"" }); setM("edit"); };
  const save = async () => {
    if (saving||customerLock.current||stale) return;
    if (!f.name) { setFormError("顧客名は必須です"); return; }
    customerLock.current=true;setSaving(true);
    setFormError("");
    try {
      await db.saveCustomer(f);
      setM(null);
      await reload();
    } catch (error) {
      setFormError("顧客情報を保存できませんでした。 "+error.message);
    } finally { customerLock.current=false;setSaving(false); }
  };
  const del = async (id) => {
    if (saving||customerLock.current||stale||!confirm("削除しますか？")) return;
    customerLock.current=true;setSaving(true);
    try {
      await db.deleteCustomer(id);
      setCustomers(current=>current.filter(c=>c.id!==id));
      setNotice({tone:"success",text:"顧客情報を削除しました。"});
    } catch (error) {
      setNotice({tone:"error",text:"顧客情報を削除できませんでした。",detail:error.message});
    }finally{customerLock.current=false;setSaving(false);}
  };
  return <section className="master-view" aria-label="顧客マスター一覧">
    <div className="master-toolbar">
      <span className="master-count">{visible.length}件表示 <span>／ 全{customers.length}件</span></span>
      <input className="workspace-input master-search" type="search" aria-label="顧客を検索" placeholder="顧客名・コード・電話・住所・担当者" value={query} onChange={e=>setQuery(e.target.value)}/>
      <label><input type="checkbox" checked={missingCode} onChange={e=>setMissingCode(e.target.checked)}/> PCAコード未設定のみ</label>
      <SortPicker label="顧客" columns={customerColumns} order={order} sort={sort} standard/>
      {layout.controls}
      <button type="button" className="workspace-button is-primary" disabled={saving||stale} onClick={()=>open(null)}>新規登録</button>
    </div>
    {(missingCode||query||Object.keys(filters).length>0)&&<div className="master-filter-row">
      <FilterChips labels={layout.labels} filters={filters} toggle={selectCell}/>
      <WorkspaceButton onClick={()=>{setFilters({});setMissingCode(false);setQuery("");}}>すべて解除</WorkspaceButton>
    </div>}
    <TaskNotice notice={notice} clear={setNotice}>
      {stale&&<WorkspaceButton disabled={saving} onClick={async()=>{
        setSaving(true);try{await reload();}finally{setSaving(false);}
      }}>{saving?"読込中…":"一覧を再読込"}</WorkspaceButton>}
    </TaskNotice>
    <MasterTable kind="customer" label="顧客一覧" layout={layout} rows={visible} order={order} sort={sort}
      empty={customers.length?"該当する顧客がありません。":"顧客はまだ登録されていません。"}
      renderCell={(customer,key,label)=><td key={key} role="cell" className={"customer-"+(key==="addr"?"address":key)}>
        {key!=="name"&&<span>{label}</span>}
        <CellFilter active={filters[key]===String(customer[key]??"")} value={customer[key]} onClick={()=>selectCell(key,customer[key])}/>
      </td>}
      actions={customer=>(
              <div className="master-row-actions">
                <button type="button" className="workspace-button" disabled={saving||stale} onClick={()=>open(customer)}>編集</button>
                <button type="button" className="workspace-button is-danger" disabled={saving||stale} onClick={()=>del(customer.id)}>削除</button>
              </div>
      )}/>
    {m==="edit"&&<Modal title={f.id?"顧客編集":"顧客登録"} onClose={()=>{if(!saving)setM(null);}}>
      {formError&&<WorkspaceNotice tone="error">{formError}</WorkspaceNotice>}
      <div className="document-form-grid" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
        <Field label="顧客コード"><input style={INP} value={f.code||""} onChange={e=>upd("code",e.target.value)} placeholder="C001"/></Field>
        <Field label="顧客名 *"><input style={INP} value={f.name||""} onChange={e=>upd("name",e.target.value)} placeholder="サンプル商店"/></Field>
        <Field label="住所"><input style={INP} value={f.addr||""} onChange={e=>upd("addr",e.target.value)}/></Field>
        <Field label="担当者"><input style={INP} value={f.contact||""} onChange={e=>upd("contact",e.target.value)}/></Field>
        <Field label="TEL"><input style={INP} value={f.tel||""} onChange={e=>upd("tel",e.target.value)}/></Field>
        <Field label="支払いサイト（日）"><input style={INP} type="number" value={f.dueDays||30} onChange={e=>upd("dueDays",e.target.value)}/></Field>
      </div>
      <Field label="振込先（請求書デフォルト）"><input style={{ ...INP, marginTop:4 }} value={f.bank||""} onChange={e=>upd("bank",e.target.value)}/></Field>
      <Field label="備考"><input style={{ ...INP, marginTop:4 }} value={f.note||""} onChange={e=>upd("note",e.target.value)}/></Field>
      <div style={{ display:"flex", gap:8, marginTop:14, justifyContent:"flex-end" }}>
        <Btn disabled={saving||stale} onClick={()=>setM(null)}>キャンセル</Btn>
        <button type="button" className="workspace-button is-primary" onClick={save} disabled={saving}>{saving?"保存中…":"保存"}</button>
      </div>
    </Modal>}
  </section>;
}
