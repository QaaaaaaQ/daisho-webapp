import {mapDocument} from '../../src/lib/workflow-client.js';
const data=()=>window.__fixtures;
const clone=v=>JSON.parse(JSON.stringify(v));
export const supabase={auth:{getSession:async()=>({data:{session:data().session}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>{}},from:()=>({update:()=>({eq:async()=>({})})})};
export const db={
 getStocktakeLots:async()=>new Set((data().lots||[]).map(l=>l.product_id)),
 listInputEvents:async()=>clone(data().events||[]),
 applyStocktake:async(month,rows)=>{
   window.__requests.push({p_action:'stocktake',month,rows});
   for(const row of rows)data().products.find(p=>p.id===row.id).stock=row.actual;
   return {changes:rows};
 },
 getDocuments:async()=>{
  if(data().failHistory) throw new Error('test history failure');
  return clone(data().docs).map(mapDocument);
 },
 updateStock:async(id,change)=>{
  window.__requests.push({p_action:'adjust',id,change});
  const product=data().products.find(p=>p.id===id);
  product.stock+=change;
  return product.stock;
 },
 invoiceDeliveryNotes:async(ids,doc)=>{
  window.__requests.push({p_action:'invoice',ids});
  const notes=data().docs.filter(d=>ids.includes(d.id));
  const number=window.__requests.filter(r=>r.p_action==='invoice').length;
  const inv={...notes[0],id:'invoice'+number,doc_type:'請求書',doc_no:'INV-0'+number,items:doc.items||notes[0].items,source_document_ids:ids};
  notes.forEach(note=>note.converted_to_document_id=inv.id);
  data().docs.unshift(inv);
  return mapDocument(inv);
 },
 saveProduct:async product=>{
   window.__requests.push({p_action:'product'});
   data().products.push({...product,id:'test-product',tax_rate:product.taxRate});
 },
 getProducts:async()=>{
   if(data().failProducts)throw new Error('test products failure');
   return clone(data().products).map(p=>({...p,taxRate:p.tax_rate}));
 },
  isLoginOwner:async()=>false,getProductStatusAudit:async()=>[],recordInputEvent:async e=>{(data().audit??=[]).push(e)},
  getUserRole:async()=>'admin',getInventory:async()=>({
    locations:[{id:'L',name:'テスト'}],lots:clone(data().lots||[]),reservations:clone(data().reservations||[])
  }),
  inventoryWorkflow:async(action,document_id)=>{
    window.__requests.push({p_action:action,document_id});
    data().reservations=[{id:'r',document_id,status:action==='reserve'?'reserved':'shipped',quantity_kg:1,case_count:1}];
  },
  getPayments:async()=>{
    data().paymentReads=(data().paymentReads||0)+1;
    if(data().failPayments)throw new Error('test payments failure');
    return clone(data().payments||[]);
  },
  allocatePayment:async(paymentId,docId,amount)=>{
    window.__requests.push({p_action:'allocate'});
    const doc=data().docs.find(d=>d.id===docId);
    data().payments.find(p=>p.id===paymentId).payment_allocations.push({id:'test',amount,documents:doc});
  },
  listUsers:async()=>[{user_id:data().session.user.id,email:'test@example.invalid',role:'admin'}],
 getCustomers:async()=>data().customers||[{id:'c1',name:'Demo buyer 1',code:'C-001'}],getCompany:async()=>({name:'DAISHO / TEST DATA',adminEmails:'test@example.invalid',logoImg:'',sealImg:'',personSealImg:''}),
 voidDocument:async(id,reason,reverseStock=false)=>{
  window.__requests.push({p_action:'void',p_payload:{id,reason,reverseStock}});
  const d=data().docs.find(d=>d.id===id);d.voided_at=new Date().toISOString();d.void_reason=reason;return mapDocument(d);
 },
 saveDocument:async(doc)=>{
  window.__requests.push({p_action:'create',p_payload:{doc}});
  const d={id:'55555555-5555-4555-8555-'+String(data().docs.length+1).padStart(12,'0'),doc_type:doc.docType,date:doc.date,customer:doc.customer,items:doc.items,doc_no:'DEL-NEW',created_at:new Date().toISOString(),updated_at:new Date().toISOString(),stock_managed:doc.stockManaged};
  data().docs.unshift(d);return {...mapDocument(d),_effects:{newProducts:[],stockLogs:[{name:'Demo item',qty:2}]}};
 }
};
export const signInWithGoogle=async()=>{};
export const aiParse=async()=>({need_info:false,doc:{docType:'\u7d0d\u54c1\u66f8',date:'2026-10-28',customer:'Demo buyer 1',items:clone(data().docs[1].items)}});
export const aiChat=async()=>'';
export const getStockLogs=async()=>{
 if(data().failLogs)throw new Error('test logs failure');
 return [];
};
let preview=null;
export const setEmployeePreview=id=>{preview=id};
export const isEmployeePreview=()=>Boolean(preview);
export const receiveStock=async(id,name,qty)=>db.updateStock(id,qty);
export const autoRegisterAndStock=async(doc)=>doc._effects||{newProducts:[],stockLogs:[]};
