import {readAll,joinAllocations} from './read-all.js';
import { createClient } from "@supabase/supabase-js";
import { directSale, normalizeDocument, validateDocument } from "./domain.js";
import { createWorkflowClient, mapDocument } from "./workflow-client.js";

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

const normalizeDoc = mapDocument;
const workflow = createWorkflowClient(
  (name,args)=>supabase.rpc(name,args),
  async()=>{const {data,error}=await supabase.auth.getSession();if(error)throw error;return data.session?.user?.id;},
  typeof sessionStorage === 'undefined' ? null : sessionStorage
);
function documentPayload(doc) {
  const n=normalizeDocument(doc);
  const error=validateDocument(n);if(error)throw new Error(error);
  const fields=['docType','date','customer','subject','dueDate','bank','note','amount','description',
    'toAddr','toContact','items','expiryDate','conditions','stockManaged','inventoryMode'];
  return Object.fromEntries(fields.filter(k=>n[k]!==undefined).map(k=>[k,n[k]]));
}
function resultDocument(result) {
  return {...normalizeDoc(result.document),_effects:{newCustomer:result.newCustomer,newProducts:result.newProducts||[],stockLogs:result.stockLogs||[]}};
}

let previewActorId = null;
export function setEmployeePreview(actorId) { previewActorId = actorId || null; }
export function isEmployeePreview() { return Boolean(previewActorId); }

const dbImpl = {
  // ── Documents ──────────────────────────────────────────────
  async getDocuments() {
    const actorId=previewActorId;
    const rows=await readAll('書類',()=>{
      const q=supabase.from('documents').select('*,inventory_reservations(status)',{count:'exact'}).order('created_at',{ascending:false});
      return actorId?q.eq('created_by',actorId):q;
    });
    return rows.map(normalizeDoc);
  },
  async saveDocument(doc, user) {
    if(!user?.id)throw new Error("\u30ed\u30b0\u30a4\u30f3\u304c\u5fc5\u8981\u3067\u3059");
    return resultDocument(await workflow('create',{doc:directSale(documentPayload(doc))}));
  },
  async updateDocument(id, doc) {
    return resultDocument(await workflow('update',{id,expectedUpdatedAt:doc.updatedAt,doc:documentPayload(doc)}));
  },
  async appendMissingShipment(id, doc, addedIndex, expectedStock, allowNegative) {
    return resultDocument(await workflow('append_missing_shipment',{id,expectedUpdatedAt:doc.updatedAt,doc:documentPayload(doc),addedIndex,expectedStock,allowNegative}));
  },
  async removeDuplicateInvoiceSource(id, doc, sourceId) {
    return resultDocument(await workflow('remove_duplicate_source',{id,expectedUpdatedAt:doc.updatedAt,doc:documentPayload(doc),sourceId}));
  },
  async excludeCashPaidSource(invoice, sourceId, expectedAmount) {
    return resultDocument(await workflow('exclude_cash_paid_source',{
      id:invoice.id,expectedUpdatedAt:invoice.updatedAt,sourceId,expectedAmount,
    }));
  },
  async voidDocument(id, reason, reverseStock=false) {
    return resultDocument(await workflow('void',{id,reason,reverseStock}));
  },
  async invoiceDeliveryNotes(sourceIds, doc) {
    const fields=['date','dueDate','bank','subject','note'];
    return resultDocument(await workflow('invoice',{sourceIds:[...sourceIds].sort(),doc:Object.fromEntries(fields.filter(k=>doc[k]!==undefined).map(k=>[k,doc[k]]))}));
  },

  // ── Company ────────────────────────────────────────────────
  async getCompany() {
    const fields = "id,name,manager,addr,tel,fax,reg_no,bank_a,bank_b,admin_emails,seal_img,person_seal_img,logo_img";
    const { data, error } = await supabase.from("company_settings").select(fields).limit(1).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return { name: data.name, manager: data.manager, addr: data.addr, tel: data.tel, fax: data.fax,
      regNo: data.reg_no, bankA: data.bank_a, bankB: data.bank_b, adminEmails: data.admin_emails || "",
      sealImg: data.seal_img || "", personSealImg: data.person_seal_img || "", logoImg: data.logo_img || "", _id: data.id };
  },
  async saveCompany(co) {
    const { data: ex, error: findError } = await supabase.from("company_settings").select("id").limit(1).maybeSingle();
    if (findError) throw findError;
    const payload = { name: co.name, manager: co.manager, addr: co.addr, tel: co.tel, fax: co.fax,
      reg_no: co.regNo, bank_a: co.bankA, bank_b: co.bankB, admin_emails: co.adminEmails || "",
      seal_img: co.sealImg || null, person_seal_img: co.personSealImg || null, logo_img: co.logoImg || null };
    if (ex) { const { error } = await supabase.from("company_settings").update(payload).eq("id", ex.id).select("id").single(); if (error) throw error; }
    else { const { error } = await supabase.from("company_settings").insert([payload]); if (error) throw error; }
  },

  // ── Products ───────────────────────────────────────────────
  async getProducts() {
    const data=await readAll('商品',()=>supabase.from('products').select('*',{count:'exact'}).order('code'));
    return data.map(function(r) {
      return { id: r.id, code: r.code, name: r.name, origin: r.origin, unit: r.unit,
        price: r.price, purchasePrice: r.purchase_price, category: r.category,
        taxRate: r.tax_rate, caseQty: r.case_qty, qtyPerCase: r.qty_per_case,
        stock: r.stock, note: r.note, archivedAt: r.archived_at, pendingReview: r.pending_review };
    });
  },
  async reviewPendingProduct(id) {
    const {error}=await supabase.rpc('review_pending_product',{p_id:id});
    if(error)throw error;
  },
  async saveProduct(p) {
    const nullableInteger = (value) => value === "" || value == null ? null : Number(value);
    const payload = { code: p.code, name: p.name, origin: p.origin, unit: p.unit,
      price: p.price, purchase_price: p.purchasePrice || null, category: p.category || null,
      tax_rate: p.taxRate, case_qty: nullableInteger(p.caseQty), qty_per_case: nullableInteger(p.qtyPerCase),
      note: p.note };
    if (p.id) {
      const { data, error } = await supabase.from("products").update(payload).eq("id", p.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('商品を更新できません。商品が削除されたか、操作権限がありません。最新情報を確認してください。');
    } else {
      const { error } = await supabase.from("products").insert([payload]);
      if (error) throw error;
    }
  },
  async setProductCategory(id,expected,category) {
    let query=supabase.from('products').update({category}).eq('id',id);
    query=expected==null ? query.is('category',null) : query.eq('category',expected);
    const {data,error}=await query.select('id').maybeSingle();
    if(error)throw error;
    if(!data)throw new Error('商品マスターが更新されました。最新情報を確認してください。');
  },
  async setProductArchived(id, archived, reason, expectedStock) {
    const {error}=await supabase.rpc('set_product_archived',{p_product_id:id,p_archived:archived,p_reason:reason,p_expected_stock:expectedStock});
    if(error)throw error;
  },
  async getProductStatusAudit(id) {
    const {data,error}=await supabase.rpc('list_product_status_audit',{p_product_id:id});
    if(error)throw error;return data||[];
  },
  async deleteMisregisteredProduct(id,expectedStock,reason) {
    const {error}=await supabase.rpc('delete_misregistered_product',{p_product_id:id,p_expected_stock:expectedStock,p_reason:reason});
    if(error)throw error;
  },
  async getDeletedProductHistory() {
    const {data,error}=await supabase.rpc('list_deleted_product_history');
    if(error)throw error;return data||[];
  },
  async getStocktakeLots() {
    const data=await readAll('棚卸ロット',()=>supabase.from('inventory_lots').select('id,product_id',{count:'exact'}));
    return new Set(data.map(row=>row.product_id));
  },
  async stocktakeHistory(month) {
    const {data,error}=await supabase.rpc('month_end_stocktake',{p_action:'history',p_payload:{month},p_request_id:null});
    if(error)throw error;
    return data;
  },
  applyStocktake(month,rows) {
    return workflow('stocktake',{month,rows});
  },
  async updateStock(id, change, reason) {
    if(!Number.isFinite(Number(change))||!Number(change)||!String(reason||'').trim())throw new Error("\u6570\u91cf\u3068\u7406\u7531\u3092\u5165\u529b\u3057\u3066\u304f\u3060\u3055\u3044");
    const result=await workflow('adjust',{productId:id,change:Number(change),reason:String(reason).trim()});
    return Number(result.stock);
  },
  async isLoginOwner() {
    const {data,error}=await supabase.rpc('is_admin'); if(error)throw error; return data===true;
  },
  async getUserRole() {
    const {data,error}=await supabase.rpc('current_user_role'); if(error)throw error; return data;
  },
  async listUsers() {
    const {data,error}=await supabase.rpc('list_app_users'); if(error)throw error; return data||[];
  },
  async setUserRole(userId,role) {
    const {error}=await supabase.rpc('set_user_role',{p_user_id:userId,p_role:role}); if(error)throw error;
  },
  async getInventory() {
    const actorId=previewActorId;
    const [locations,lots,reservations]=await Promise.all([
      readAll('倉庫',()=>supabase.from('inventory_locations').select('*',{count:'exact'}).eq('active',true).order('name')),
      readAll('ロット',()=>supabase.from('inventory_lots').select('*,products(id,code,name,unit),inventory_locations(id,name)',{count:'exact'}).order('expires_on',{ascending:true,nullsFirst:false})),
      readAll('在庫予約',()=>supabase.from('inventory_reservations').select('*,documents(doc_no,customer,created_by),products(name,code),inventory_locations(name)',{count:'exact'}).order('created_at',{ascending:false}))
    ]);
    return {locations,lots,reservations:reservations.map(r=>actorId && r.documents?.created_by!==actorId ? {...r,documents:null} : r)};
  },
  async createInventoryLocation(name) {
    const {data,error}=await supabase.rpc('create_inventory_location',{p_name:name}); if(error)throw error; return data;
  },
  async createInventoryLot(values) {
    const {data,error}=await supabase.rpc('create_inventory_lot',{p_product_id:values.productId,p_location_id:values.locationId,
      p_lot_code:values.lotCode,p_received_on:values.receivedOn||null,p_expires_on:values.expiresOn||null,p_kg:Number(values.kg),p_cases:Number(values.cases),p_event:values.event||'opening_balance',p_note:values.note||null});
    if(error)throw error; return data;
  },
  async inventoryWorkflow(action,documentId,locationId,note) {
    const {data,error}=await supabase.rpc('inventory_workflow',{p_action:action,p_document_id:documentId,p_location_id:locationId||null,p_note:note||null});
    if(error)throw error; return data;
  },
  async getPayments() {
    const actorId=previewActorId;
    const [payments,allocations]=await Promise.all([
      readAll('入金',()=>supabase.from('payments').select('id,payment_date,payer,amount,reference',{count:'exact'}).order('payment_date',{ascending:false})),
      readAll('割当',()=>supabase.from('payment_allocations').select('id,payment_id,document_id,amount,documents(doc_no,customer,created_by)',{count:'exact'}).order('created_at'))
    ]);
    return joinAllocations(payments,allocations,actorId);
  },
  async createManualPayment(payment) {
    const key=`daisho-manual-payment:${payment.date}:${String(payment.payer).trim().normalize('NFKC')}:${Number(payment.amount)}:${String(payment.reference||'').trim().normalize('NFKC')}`;
    let requestId;try{requestId=sessionStorage.getItem(key);}catch{}
    requestId||=crypto.randomUUID();try{sessionStorage.setItem(key,requestId);}catch{}
    const {data,error}=await supabase.rpc('create_manual_payment',{p_payment_date:payment.date,p_payer:payment.payer,p_amount:Number(payment.amount),p_reference:payment.reference||'',p_request_id:requestId});
    if(error)throw error;try{sessionStorage.removeItem(key);}catch{} return data;
  },
  async allocatePayment(paymentId,documentId,amount) {
    const key=`daisho-payment-allocation:${paymentId}:${documentId}:${Number(amount)}`;
    let requestId;try{requestId=sessionStorage.getItem(key);}catch{}
    requestId||=crypto.randomUUID();try{sessionStorage.setItem(key,requestId);}catch{}
    const {data,error}=await supabase.rpc('allocate_payment',{p_payment_id:paymentId,p_document_id:documentId,p_amount:Number(amount),p_request_id:requestId});
    if(error)throw error;try{sessionStorage.removeItem(key);}catch{} return data;
  },
  async repairLegacyTax(documentId,expectedUpdatedAt,rates) {
    const {data,error}=await supabase.rpc('repair_legacy_document_tax',{p_document_id:documentId,p_expected_updated_at:expectedUpdatedAt,p_rates:rates});
    if(error)throw error; return data;
  },
  async recordInputEvent({docType,eventType,issueCode,fieldName,documentId=null}) {
    const {error}=await supabase.rpc('record_document_input_event',{p_doc_type:docType,p_event_type:eventType,p_issue_code:issueCode,p_field_name:fieldName,p_document_id:documentId});
    if(error)throw error;
  },
  async listInputEvents({actorId=null,docType=null,from=null,to=null,limit=200}={}) {
    const {data,error}=await supabase.rpc('list_document_input_events',{p_actor_id:actorId||null,p_doc_type:docType||null,p_from:from||null,p_to:to||null,p_limit:limit});
    if(error)throw error; return data||[];
  },

  // ── Customers ──────────────────────────────────────────────
  async getCustomers() {
    const data=await readAll('顧客',()=>supabase.from('customers').select('*',{count:'exact'}).order('code'));
    return data.map(function(r) {
      return { id: r.id, code: r.code, name: r.name, addr: r.addr, contact: r.contact,
        tel: r.tel, bank: r.bank, dueDays: r.due_days, note: r.note, documentCategory:r.document_category };
    });
  },
  async saveCustomer(c) {
    const payload = { code: c.code, name: c.name, addr: c.addr, contact: c.contact,
      tel: c.tel, bank: c.bank, due_days: c.dueDays, note: c.note };
    if (c.id) {
      const { error } = await supabase.from("customers").update(payload).eq("id", c.id).select("id").single();
      if (error) throw error;
    } else {
      const { error } = await supabase.from("customers").insert([payload]);
      if (error) throw error;
    }
  },
  async setCustomerCode(id,expected,code) {
    let query=supabase.from('customers').update({code}).eq('id',id);
    query=expected==null ? query.is('code',null) : query.eq('code',expected);
    const {data,error}=await query.select('id').maybeSingle();
    if(error)throw error;
    if(!data)throw new Error('顧客マスターが更新されました。最新情報を確認してください。');
  },
  async deleteCustomer(id) {
    const { error } = await supabase.from("customers").delete().eq("id", id).select("id").single();
    if (error) throw error;
  },
};

const previewReads = new Set(['isLoginOwner','getDocuments','getCompany','getProducts','getCustomers','getInventory','getPayments','getUserRole']);
export const db = new Proxy(dbImpl, { get(target,key,receiver) {
  const value=Reflect.get(target,key,receiver);
  if(typeof value!=='function')return value;
  return (...args)=>{
    if(previewActorId && !previewReads.has(key)) return Promise.reject(new Error('スタッフ画面の確認中は変更できません。管理者画面に戻って操作してください。'));
    return value.apply(target,args);
  };
} });

// ── AI (Gemini Edge Function) ──────────────────────────────
// input は文字列（単発）または会話履歴の配列 [{role,content},...]
// 戻り値は対話型ラッパー { need_info:boolean, message:string, doc:object|null }
export async function aiParse(input, company, customers = [], products = []) {
  const custNames = customers.map(c => c.name);
  const prodInfo = products.filter(p=>!p.archivedAt).map(p => ({ id:p.id, code:p.code, name: p.name, origin: p.origin, unit: p.unit, price: p.price, taxRate: p.taxRate }));
  const messages = Array.isArray(input) ? input : [{ role: "user", content: String(input) }];
  const { data, error } = await supabase.functions.invoke("ai", { body: { messages, type: "parse", company, customers: custNames, products: prodInfo } });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data;
}
export async function aiChat(messages, company) {
  const { data, error } = await supabase.functions.invoke("ai", { body: { messages, type: "chat", company } });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data?.text || "";
}

export async function signInWithGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } });
  if (error) throw error;
}

// ── 入庫処理 ─────────────────────────────────────────────────
export async function receiveStock(productId, productName, qty, supplier, note) {
  if(!Number.isFinite(Number(qty))||Number(qty)<=0)throw new Error("\u5165\u5eab\u6570\u91cf\u306f0\u3088\u308a\u5927\u304d\u304f\u3057\u3066\u304f\u3060\u3055\u3044");
  return db.updateStock(productId,Number(qty),"\u5165\u5eab: "+(supplier||'')+' '+(note||''));
}
// Compatibility with callers: the transaction has already registered stock.
// This function deliberately performs NO additional writes.
export async function autoRegisterAndStock(doc) {
  return doc._effects || {newCustomer:null,newProducts:[],stockLogs:[]};
}

export async function getStockLogs(productId) {
  const [legacy, movements] = await Promise.all([
    supabase.from("stock_logs").select("*").eq("product_id", productId).order("created_at", { ascending: false }).limit(50),
    supabase.from("inventory_movements").select("*").eq("product_id", productId).in("event", ["receipt", "shipment"]).order("created_at", { ascending: false }).limit(50),
  ]);
  if (legacy.error) throw legacy.error;
  if (movements.error) throw movements.error;
  const lotLogs = (movements.data || []).map(m => ({
    created_at: m.created_at,
    change: Number(m.quantity_kg) * (m.event === "shipment" ? -1 : 1),
    reason: (m.event === "shipment" ? "予約出庫" : "ロット入庫") + (m.note ? ": " + m.note : ""),
  }));
  return [...(legacy.data || []), ...lotLogs].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,50);
}
