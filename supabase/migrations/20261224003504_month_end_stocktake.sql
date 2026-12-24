-- Month-end stocktake. Only explicit admin submissions change stock.
CREATE FUNCTION app_private.month_end_stocktake(p_action text,p_payload jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid:=auth.uid();
  previous app_private.workflow_requests%ROWTYPE;
  entry jsonb;
  product public.products%ROWTYPE;
  actual numeric;
  balance numeric;
  delta numeric;
  period text:=p_payload->>'month';
  result jsonb;
  changes jsonb:='[]';
BEGIN
  IF actor IS NULL OR public.current_user_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION '管理者権限が必要です';
  END IF;
  IF period IS NULL OR period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION '棚卸月を確認してください'; END IF;
  IF p_action='history' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('at',r.created_at,'actor',coalesce(u.email,r.actor_id::text),
      'id',r.request_id,'changes',r.response->'changes') ORDER BY r.created_at DESC),'[]')
    INTO result FROM app_private.workflow_requests r LEFT JOIN auth.users u ON u.id=r.actor_id
    WHERE r.action='stocktake' AND r.payload->>'month'=period;
    RETURN result;
  END IF;
  IF p_action IS DISTINCT FROM 'stocktake' OR p_request_id IS NULL
    OR jsonb_typeof(p_payload->'rows') IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_payload->'rows') NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION '棚卸明細を確認してください';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text || p_request_id::text,0));
  SELECT * INTO previous FROM app_private.workflow_requests WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF previous.action<>p_action OR previous.payload<>p_payload THEN RAISE EXCEPTION '重複した処理IDです'; END IF;
    RETURN previous.response;
  END IF;
  IF (SELECT count(DISTINCT (v->>'id')::uuid) FROM jsonb_array_elements(p_payload->'rows') v)
      <> jsonb_array_length(p_payload->'rows') THEN RAISE EXCEPTION '商品が重複しています'; END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(p_payload->'rows') ORDER BY (value->>'id')::uuid LOOP
    IF jsonb_typeof(entry->'actual') IS DISTINCT FROM 'number' OR jsonb_typeof(entry->'book') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION '数量を確認してください';
    END IF;
    actual:=(entry->>'actual')::numeric;
    IF actual<0 OR actual>1000000000 OR actual<>round(actual,6) THEN RAISE EXCEPTION '実在庫を確認してください'; END IF;
    SELECT * INTO product FROM public.products WHERE id=(entry->>'id')::uuid FOR UPDATE;
    IF NOT FOUND OR product.archived_at IS NOT NULL OR btrim(product.name)='送料' THEN
      RAISE EXCEPTION '対象外の商品があります。最新の在庫を取得してください';
    END IF;
    balance:=coalesce(product.stock,0);
    IF balance IS DISTINCT FROM (entry->>'book')::numeric OR product.name IS DISTINCT FROM entry->>'name'
      OR coalesce(product.unit,'') IS DISTINCT FROM entry->>'unit' THEN
      RAISE EXCEPTION '「%」の在庫または商品情報が変わりました。再読込して再確認してください',product.name;
    END IF;
    IF EXISTS (SELECT 1 FROM public.inventory_lots WHERE product_id=product.id) THEN
      RAISE EXCEPTION '「%」はロット管理商品です。ロット別に確認してください',product.name;
    END IF;
    delta:=actual-balance;
    IF delta=0 THEN CONTINUE; END IF;
    UPDATE public.products SET stock=actual WHERE id=product.id;
    INSERT INTO public.stock_logs(product_id,change,reason,created_by)
      VALUES(product.id,delta,format('月末棚卸 %s：帳簿 %s → 実在庫 %s %s',period,balance,actual,product.unit),actor);
    changes:=changes || jsonb_build_array(jsonb_build_object('id',product.id,'name',product.name,
      'code',product.code,'unit',product.unit,'book',balance,'actual',actual,'delta',delta));
  END LOOP;
  IF jsonb_array_length(changes)=0 THEN RAISE EXCEPTION '調整する差異がありません'; END IF;
  result:=jsonb_build_object('changes',changes);
  INSERT INTO app_private.workflow_requests(actor_id,request_id,action,payload,response)
    VALUES(actor,p_request_id,p_action,p_payload,result);
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION app_private.month_end_stocktake(text,jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION app_private.month_end_stocktake(text,jsonb,uuid) TO authenticated;

CREATE FUNCTION public.month_end_stocktake(p_action text,p_payload jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT app_private.month_end_stocktake(p_action,p_payload,p_request_id);
$$;
REVOKE ALL ON FUNCTION public.month_end_stocktake(text,jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.month_end_stocktake(text,jsonb,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
