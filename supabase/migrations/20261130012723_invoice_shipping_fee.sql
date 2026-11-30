-- For invoices generated from delivery notes, only a separate shipping-fee
-- product may be added or changed without altering the original shipments.
CREATE OR REPLACE FUNCTION app_private.invoice_shipment_signature(p_items jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(x.item ORDER BY x.item::text),'[]'::jsonb)
 FROM (
   SELECT jsonb_build_array(
     coalesce(nullif(it->>'productId',''),btrim(it->>'name')),
     coalesce(nullif(it->>'qty',''),'0')::numeric,
     coalesce(it->>'unit',''),coalesce(it->>'sourceDocumentId','')
   ) AS item
   FROM jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) it
   WHERE NOT (
     nullif(it->>'sourceDocumentId','') IS NULL
     AND btrim(coalesce(it->>'name',''))='送料'
     AND EXISTS (SELECT 1 FROM public.products p
       WHERE p.id::text=it->>'productId' AND btrim(p.name)='送料' AND p.archived_at IS NULL)
   )
 ) x;
$$;
REVOKE ALL ON FUNCTION app_private.invoice_shipment_signature(jsonb) FROM PUBLIC,anon,authenticated;

DO $migration$
DECLARE definition text; changed text;
BEGIN
 definition:=replace(pg_get_functiondef('app_private.sales_workflow(text,jsonb,uuid)'::regprocedure),E'\r\n',E'\n');
 changed:=replace(definition,
   $old$IF changed AND (old_doc.stock_managed IS NULL OR cardinality(old_doc.source_document_ids)>0 OR$old$,
   $new$IF (changed OR (cardinality(old_doc.source_document_ids)>0 AND
     app_private.invoice_shipment_signature(p_payload->'doc'->'items') IS DISTINCT FROM app_private.invoice_shipment_signature(old_doc.items)))
     AND (old_doc.stock_managed IS NULL OR (cardinality(old_doc.source_document_ids)>0 AND NOT (
     old_doc.doc_type='請求書' AND old_doc.stock_managed IS FALSE AND
     app_private.invoice_shipment_signature(p_payload->'doc'->'items') = app_private.invoice_shipment_signature(old_doc.items)
   )) OR$new$);
 IF changed=definition THEN RAISE EXCEPTION 'sales_workflow source mismatch'; END IF;
 EXECUTE changed;
END $migration$;
