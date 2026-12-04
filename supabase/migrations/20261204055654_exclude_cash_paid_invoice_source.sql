-- The delivery remains valid and cannot be included in a later invoice.
ALTER TABLE public.documents ADD COLUMN cash_paid_recorded_at timestamptz;

DO $migration$
DECLARE definition text; changed text;
BEGIN
  definition:=replace(pg_get_functiondef('app_private.sales_workflow(text,jsonb,uuid)'::regprocedure),E'\r\n',E'\n');
  changed:=replace(definition,
    $old$  ELSIF p_action='remove_duplicate_source' THEN$old$,
    $new$  ELSIF p_action='exclude_cash_paid_source' THEN
    IF public.current_user_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION '管理者権限が必要です'; END IF;
    SELECT * INTO old_doc FROM public.documents WHERE id=(p_payload->>'id')::uuid FOR UPDATE;
    IF NOT FOUND OR old_doc.doc_type<>'請求書' OR old_doc.voided_at IS NOT NULL
      OR old_doc.stock_managed IS DISTINCT FROM false OR coalesce(cardinality(old_doc.source_document_ids),0)<2
      THEN RAISE EXCEPTION '対象のまとめ請求書を確認してください'; END IF;
    IF nullif(p_payload->>'expectedUpdatedAt','') IS NULL OR (p_payload->>'expectedUpdatedAt')::timestamptz IS DISTINCT FROM old_doc.updated_at
      THEN RAISE EXCEPTION '別の操作で更新されました。再読込してください'; END IF;
    IF EXISTS(SELECT 1 FROM public.payment_allocations a WHERE a.document_id=old_doc.id)
      THEN RAISE EXCEPTION '入金消込済みの請求書です。入金記録を確認してください'; END IF;
    removed_id:=(p_payload->>'sourceId')::uuid;
    IF removed_id IS NULL OR NOT (removed_id=ANY(old_doc.source_document_ids))
      THEN RAISE EXCEPTION '元の納品書を確認してください'; END IF;
    SELECT * INTO removed_source FROM public.documents WHERE id=removed_id FOR UPDATE;
    IF NOT FOUND OR removed_source.doc_type<>'納品書' OR removed_source.customer IS DISTINCT FROM old_doc.customer
      OR removed_source.voided_at IS NOT NULL OR removed_source.converted_to_document_id IS DISTINCT FROM old_doc.id
      OR removed_source.cash_paid_recorded_at IS NOT NULL
      THEN RAISE EXCEPTION '元の納品書を確認してください'; END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(old_doc.items) x WHERE x->>'sourceDocumentId'=removed_id::text)
      IS DISTINCT FROM jsonb_array_length(removed_source.items)::bigint
      THEN RAISE EXCEPTION '請求書と元の納品書の明細を確認してください'; END IF;
    SELECT coalesce(jsonb_agg(x.value ORDER BY x.ordinality),'[]'::jsonb) INTO without_source
      FROM jsonb_array_elements(old_doc.items) WITH ORDINALITY x(value,ordinality)
      WHERE x.value->>'sourceDocumentId' IS DISTINCT FROM removed_id::text;
    prepared:=app_private.prepare_document(jsonb_build_object(
      'docType','請求書','date',old_doc.date,'customer',old_doc.customer,'items',without_source),false);
    IF (prepared->>'amount')::numeric IS DISTINCT FROM (p_payload->>'expectedAmount')::numeric
      THEN RAISE EXCEPTION '請求金額が表示と一致しません。再読込してください'; END IF;
    UPDATE public.documents SET cash_paid_recorded_at=now(),converted_to_document_id=NULL,converted_at=NULL WHERE id=removed_id;
    UPDATE public.documents SET items=without_source,amount=(prepared->>'amount')::numeric,tax_summary=prepared->'taxSummary',
      source_document_ids=array_remove(old_doc.source_document_ids,removed_id) WHERE id=old_doc.id RETURNING * INTO doc;
  ELSIF p_action='remove_duplicate_source' THEN$new$);
  IF changed=definition THEN RAISE EXCEPTION 'sales_workflow action location differs'; END IF;
  definition:=changed;
  changed:=replace(definition,
    $old$AND d.doc_type='納品書' AND d.voided_at IS NULL AND d.converted_to_document_id IS NULL$old$,
    $new$AND d.doc_type='納品書' AND d.voided_at IS NULL AND d.converted_to_document_id IS NULL AND d.cash_paid_recorded_at IS NULL$new$);
  IF changed=definition THEN RAISE EXCEPTION 'sales_workflow invoice eligibility differs'; END IF;
  EXECUTE changed;
END $migration$;
