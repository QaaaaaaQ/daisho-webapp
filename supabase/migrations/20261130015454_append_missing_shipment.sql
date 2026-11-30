-- Add one previously unrecorded shipment and link it to an existing combined
-- invoice in one transaction. Existing source items remain protected.
DO $migration$
DECLARE definition text; changed text;
BEGIN
 definition:=replace(pg_get_functiondef('app_private.sales_workflow(text,jsonb,uuid)'::regprocedure),E'\r\n',E'\n');
 changed:=replace(definition,
  $old$delta numeric; balance numeric; product_name text;$old$,
  $new$delta numeric; balance numeric; product_name text;
  line_index integer; extra_line jsonb; rest_items jsonb; new_delivery public.documents%ROWTYPE;
  invoice_input jsonb; new_items jsonb; item_date date; item_product uuid; item_quantity numeric;$new$);
 IF changed=definition THEN RAISE EXCEPTION 'sales_workflow declarations differ'; END IF;
 definition:=changed;
 changed:=replace(definition,
  $old$  ELSIF p_action='adjust' THEN$old$,
  $new$  ELSIF p_action='append_missing_shipment' THEN
    IF public.current_user_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION '管理者権限が必要です'; END IF;
    SELECT * INTO old_doc FROM public.documents WHERE id=(p_payload->>'id')::uuid FOR UPDATE;
    IF NOT FOUND OR old_doc.doc_type<>'請求書' OR old_doc.voided_at IS NOT NULL OR old_doc.stock_managed IS DISTINCT FROM false OR cardinality(old_doc.source_document_ids)=0 THEN
      RAISE EXCEPTION '対象のまとめ請求書を確認してください';
    END IF;
    IF nullif(p_payload->>'expectedUpdatedAt','') IS NULL OR (p_payload->>'expectedUpdatedAt')::timestamptz IS DISTINCT FROM old_doc.updated_at THEN RAISE EXCEPTION '別の操作で更新されました。再読込してから編集してください'; END IF;
    invoice_input:=p_payload->'doc';
    IF invoice_input->>'docType'<>'請求書' OR btrim(invoice_input->>'customer') IS DISTINCT FROM btrim(old_doc.customer) OR jsonb_typeof(invoice_input->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '請求書の取引先・明細を確認してください'; END IF;
    line_index:=(p_payload->>'addedIndex')::integer;
    IF line_index IS NULL OR line_index<0 OR line_index>=jsonb_array_length(invoice_input->'items') THEN RAISE EXCEPTION '追加明細を確認してください'; END IF;
    extra_line:=invoice_input->'items'->line_index;
    IF nullif(extra_line->>'sourceDocumentId','') IS NOT NULL OR nullif(extra_line->>'productId','') IS NULL OR btrim(coalesce(extra_line->>'name',''))='送料' THEN RAISE EXCEPTION '追加商品の明細を確認してください'; END IF;
    rest_items:=(invoice_input->'items')-line_index;
    IF app_private.invoice_shipment_signature(rest_items) IS DISTINCT FROM app_private.invoice_shipment_signature(old_doc.items) THEN RAISE EXCEPTION '元の納品明細は変更できません。追加分のみ確認してください'; END IF;
    item_date:=(extra_line->>'date')::date; item_product:=(extra_line->>'productId')::uuid; item_quantity:=(extra_line->>'qty')::numeric;
    IF item_date IS NULL OR item_quantity IS NULL OR item_quantity<=0 THEN RAISE EXCEPTION '出荷日・数量を確認してください'; END IF;
    SELECT coalesce(p.stock,0),p.name INTO balance,product_name FROM public.products p WHERE p.id=item_product AND p.archived_at IS NULL FOR UPDATE;
    IF NOT FOUND OR btrim(product_name) IS DISTINCT FROM btrim(extra_line->>'name') THEN RAISE EXCEPTION '商品マスターを確認してください'; END IF;
    IF nullif(p_payload->>'expectedStock','') IS NULL OR balance IS DISTINCT FROM (p_payload->>'expectedStock')::numeric THEN RAISE EXCEPTION '在庫が変更されました。最新の在庫を確認してください'; END IF;
    IF EXISTS(SELECT 1 FROM public.inventory_lots l WHERE l.product_id=item_product) THEN RAISE EXCEPTION 'ロット管理商品は在庫・入金連携から出荷してください'; END IF;
    IF balance-item_quantity<0 AND coalesce((p_payload->>'allowNegative')::boolean,false) IS NOT TRUE THEN RAISE EXCEPTION '在庫不足です。管理者がマイナス在庫を確認してください'; END IF;
    IF EXISTS(SELECT 1 FROM public.documents existing CROSS JOIN LATERAL jsonb_array_elements(existing.items) item
      WHERE existing.doc_type='納品書' AND existing.voided_at IS NULL AND existing.customer=old_doc.customer AND existing.date=item_date
        AND (item->>'productId'=item_product::text OR btrim(item->>'name')=btrim(product_name)) AND (item->>'qty')::numeric=item_quantity) THEN
      RAISE EXCEPTION '同じ取引先・日付・商品・数量の納品書があります。重複を確認してください';
    END IF;
    prepared:=app_private.prepare_document(jsonb_build_object('docType','納品書','date',item_date,'customer',old_doc.customer,'items',jsonb_build_array(extra_line),'stockManaged',true),true);
    SELECT * INTO new_delivery FROM public.create_document(prepared);
    UPDATE public.documents SET tax_summary=prepared->'taxSummary',workflow_version=2,inventory_mode='ship',converted_to_document_id=old_doc.id,converted_at=now() WHERE id=new_delivery.id RETURNING * INTO new_delivery;
    UPDATE public.products SET stock=balance-item_quantity WHERE id=item_product;
    INSERT INTO public.stock_logs(product_id,change,reason,doc_id,created_by)
      VALUES(item_product,-item_quantity,'出荷記録の補記・在庫要確認: '||new_delivery.doc_no,new_delivery.id,actor);
    effects:=jsonb_build_array(jsonb_build_object('productId',item_product,'name',product_name,'qty',item_quantity,'change',-item_quantity));
    new_items:=jsonb_set(invoice_input->'items',ARRAY[line_index::text],(prepared->'items'->0)||jsonb_build_object('sourceDocumentId',new_delivery.id,'sourceDocNo',new_delivery.doc_no));
    prepared:=app_private.prepare_document(invoice_input||jsonb_build_object('items',new_items),false);
    UPDATE public.documents SET date=(prepared->>'date')::date,subject=prepared->>'subject',due_date=nullif(prepared->>'dueDate','')::date,
      bank=prepared->>'bank',note=prepared->>'note',amount=(prepared->>'amount')::numeric,description=prepared->>'description',
      to_addr=prepared->>'toAddr',to_contact=prepared->>'toContact',items=prepared->'items',tax_summary=prepared->'taxSummary',
      source_document_ids=array_append(old_doc.source_document_ids,new_delivery.id)
      WHERE id=old_doc.id RETURNING * INTO doc;
    output:=jsonb_build_object('document',to_jsonb(doc),'stockLogs',effects,'newProducts','[]'::jsonb,'newCustomer',NULL,'deliveryDocNo',new_delivery.doc_no);
  ELSIF p_action='adjust' THEN$new$);
 IF changed=definition THEN RAISE EXCEPTION 'sales_workflow action location differs'; END IF;
 EXECUTE changed;
END $migration$;
