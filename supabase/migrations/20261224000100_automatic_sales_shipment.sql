-- Only new direct sales ship. The separate invoice action retains the original shipment.
-- Fail closed if the installed workflow differs. No historical rows are rewritten.
DO $migration$
DECLARE
  original text;
  revised text;
  step text;
BEGIN
  original := replace(pg_get_functiondef('app_private.sales_workflow(text,jsonb,uuid)'::regprocedure),E'\r\n',E'\n');
  revised := replace(original,
    $old$manage := (p_payload->'doc'->>'docType' IN ('納品書','請求書')) AND
      coalesce((p_payload->'doc'->>'stockManaged')::boolean,p_payload->'doc'->>'docType'='納品書');$old$,
    $new$manage := p_payload->'doc'->>'docType' IN ('納品書','請求書','領収書')
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_payload->'doc'->'items') line
                  WHERE btrim(line->>'name') <> '送料');$new$);
  IF revised=original THEN RAISE EXCEPTION 'Unexpected create policy'; END IF;
  step := replace(revised,
    $old$inventory_mode=CASE WHEN (prepared->>'docType')='納品書' THEN coalesce(prepared->>'inventoryMode',CASE WHEN manage THEN 'ship' ELSE 'none' END) ELSE 'none' END$old$,
    $new$inventory_mode=CASE WHEN manage THEN 'ship' ELSE 'none' END$new$);
  IF step=revised THEN RAISE EXCEPTION 'Unexpected inventory mode'; END IF;
  revised := replace(step,
    $old$ IF doc.inventory_mode='reserve' THEN PERFORM public.inventory_workflow('reserve',doc.id,NULL,'受注確定'); END IF;$old$, '');
  IF step=revised THEN RAISE EXCEPTION 'Unexpected reservation hook'; END IF;
  EXECUTE revised;

  -- Freight is billed, never stocked. Retain normal item and tax validation.
  original := pg_get_functiondef('app_private.prepare_document(jsonb,boolean)'::regprocedure);
  revised := replace(original,'IF p_manage THEN',
    $new$IF p_manage AND btrim(it->>'name') <> '送料' THEN$new$);
  IF original=revised THEN RAISE EXCEPTION 'Unexpected item validation'; END IF;
  EXECUTE revised;

  original := pg_get_functiondef('app_private.sync_stock_v2(public.documents,boolean)'::regprocedure);
  revised := replace(original,
    $old$IF move.delta<0 AND coalesce(balance,0)+move.delta<0 AND NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=move.id AND p.pending_review) THEN RAISE EXCEPTION '在庫が不足しています。入庫数量を確認してください'; END IF;$old$,
    $new$-- Allow negative sales balances for month-end reconciliation.$new$);
  IF original=revised THEN RAISE EXCEPTION 'Unexpected stock policy'; END IF;
  step := replace(revised,'WHERE NOT p_reverse AND p_doc.stock_managed IS TRUE',
    $new$WHERE NOT p_reverse AND p_doc.stock_managed IS TRUE AND btrim(it->>'name') <> '送料'$new$);
  IF step=revised THEN RAISE EXCEPTION 'Unexpected shipment reconciliation'; END IF;
  EXECUTE step;
END $migration$;
