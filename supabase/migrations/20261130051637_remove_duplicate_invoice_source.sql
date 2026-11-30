-- An explicitly confirmed duplicate may be removed only when it is the sole
-- item on an unshipped source delivery with no inventory records.
DO $migration$
DECLARE definition text; changed text;
BEGIN
 definition:=replace(pg_get_functiondef('app_private.sales_workflow(text,jsonb,uuid)'::regprocedure),E'\r\n',E'\n');
 changed:=replace(definition,
  $old$line_index integer; extra_line jsonb; rest_items jsonb; new_delivery public.documents%ROWTYPE;$old$,
  $new$line_index integer; extra_line jsonb; rest_items jsonb; new_delivery public.documents%ROWTYPE;
  removed_source public.documents%ROWTYPE; removed_id uuid; removed_line jsonb; without_source jsonb;$new$);
 IF changed=definition THEN RAISE EXCEPTION 'sales_workflow declarations differ'; END IF;
 definition:=changed;
 changed:=replace(definition,
  $old$  ELSIF p_action='append_missing_shipment' THEN$old$,
  $new$  ELSIF p_action='remove_duplicate_source' THEN
    IF public.current_user_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION '管理者権限が必要です'; END IF;
    SELECT * INTO old_doc FROM public.documents WHERE id=(p_payload->>'id')::uuid FOR UPDATE;
    IF NOT FOUND OR old_doc.doc_type<>'請求書' OR old_doc.voided_at IS NOT NULL OR old_doc.stock_managed IS DISTINCT FROM false OR cardinality(old_doc.source_document_ids)<2 THEN RAISE EXCEPTION '対象のまとめ請求書を確認してください'; END IF;
    IF nullif(p_payload->>'expectedUpdatedAt','') IS NULL OR (p_payload->>'expectedUpdatedAt')::timestamptz IS DISTINCT FROM old_doc.updated_at THEN RAISE EXCEPTION '別の操作で更新されました。再読込してから編集してください'; END IF;
    removed_id:=(p_payload->>'sourceId')::uuid;
    IF removed_id IS NULL OR NOT (removed_id=ANY(old_doc.source_document_ids)) THEN RAISE EXCEPTION '元の納品書を確認してください'; END IF;
    SELECT * INTO removed_source FROM public.documents WHERE id=removed_id FOR UPDATE;
    IF NOT FOUND OR removed_source.doc_type<>'納品書' OR removed_source.customer IS DISTINCT FROM old_doc.customer OR removed_source.voided_at IS NOT NULL OR removed_source.converted_to_document_id IS DISTINCT FROM old_doc.id OR removed_source.stock_managed IS DISTINCT FROM false OR jsonb_array_length(removed_source.items)<>1 THEN RAISE EXCEPTION '元の納品書を確認してください'; END IF;
    IF EXISTS(SELECT 1 FROM public.stock_logs s WHERE s.doc_id=removed_id) OR EXISTS(SELECT 1 FROM public.inventory_reservations r WHERE r.document_id=removed_id) OR EXISTS(SELECT 1 FROM public.inventory_movements m WHERE m.document_id=removed_id) THEN RAISE EXCEPTION '在庫記録のある納品書はこの方法では取消できません'; END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(old_doc.items) x WHERE x->>'sourceDocumentId'=removed_id::text)<>1 THEN RAISE EXCEPTION '請求書の元明細を確認してください'; END IF;
    SELECT x INTO removed_line FROM jsonb_array_elements(old_doc.items) x WHERE x->>'sourceDocumentId'=removed_id::text;
    IF (removed_source.items->0->>'name',removed_source.items->0->>'qty',removed_source.items->0->>'unit',removed_source.items->0->>'amount') IS DISTINCT FROM (removed_line->>'name',removed_line->>'qty',removed_line->>'unit',removed_line->>'amount') THEN RAISE EXCEPTION '元の納品明細が一致しません'; END IF;
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(old_doc.items) x WHERE x->>'sourceDocumentId'<>removed_id::text AND x->>'name'=removed_line->>'name' AND x->>'qty'=removed_line->>'qty' AND x->>'unit'=removed_line->>'unit' AND x->>'amount'=removed_line->>'amount' AND x->>'price'=removed_line->>'price' AND x->>'date'=removed_line->>'date' AND x->>'taxRate'=removed_line->>'taxRate' AND coalesce(x->>'taxIncluded','false')=coalesce(removed_line->>'taxIncluded','false')) THEN RAISE EXCEPTION '同じ明細を確認できません。原票を確認してください'; END IF;
    invoice_input:=p_payload->'doc';
    IF invoice_input->>'docType'<>'請求書' OR btrim(invoice_input->>'customer') IS DISTINCT FROM btrim(old_doc.customer) OR jsonb_typeof(invoice_input->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '請求書を確認してください'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(invoice_input->'items') x WHERE x->>'sourceDocumentId'=removed_id::text) THEN RAISE EXCEPTION '削除する明細を確認してください'; END IF;
    SELECT coalesce(jsonb_agg(x.value ORDER BY x.ordinality),'[]'::jsonb) INTO without_source FROM jsonb_array_elements(old_doc.items) WITH ORDINALITY x(value,ordinality) WHERE x.value->>'sourceDocumentId' IS DISTINCT FROM removed_id::text;
    IF app_private.invoice_shipment_signature(invoice_input->'items') IS DISTINCT FROM app_private.invoice_shipment_signature(without_source) THEN RAISE EXCEPTION '他の納品明細は変更できません'; END IF;
    prepared:=app_private.prepare_document(invoice_input,false);
    UPDATE public.documents SET voided_at=now(),void_reason='重複登録のため取消（請求書 '||old_doc.doc_no||'）',converted_to_document_id=NULL,converted_at=NULL WHERE id=removed_id;
    UPDATE public.documents SET date=(prepared->>'date')::date,subject=prepared->>'subject',due_date=nullif(prepared->>'dueDate','')::date,
      bank=prepared->>'bank',note=prepared->>'note',amount=(prepared->>'amount')::numeric,description=prepared->>'description',
      to_addr=prepared->>'toAddr',to_contact=prepared->>'toContact',items=prepared->'items',tax_summary=prepared->'taxSummary',
      source_document_ids=array_remove(old_doc.source_document_ids,removed_id)
      WHERE id=old_doc.id RETURNING * INTO doc;
  ELSIF p_action='append_missing_shipment' THEN$new$);
 IF changed=definition THEN RAISE EXCEPTION 'sales_workflow action location differs'; END IF;
 EXECUTE changed;
END $migration$;
