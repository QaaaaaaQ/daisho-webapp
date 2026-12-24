-- Only the existing owner may grant access. A Google identity alone is not approval.
ALTER TABLE app_private.user_roles DROP CONSTRAINT user_roles_role_check;
ALTER TABLE app_private.user_roles ADD CONSTRAINT user_roles_role_check CHECK(role IN ('admin','employee','blocked'));

CREATE OR REPLACE FUNCTION public.current_user_role() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
  IF actor IS NULL THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u JOIN auth.identities i ON i.user_id=u.id
      WHERE u.id=actor AND u.email_confirmed_at IS NOT NULL AND i.provider='google') THEN RETURN 'blocked'; END IF;
  IF public.is_admin() THEN RETURN 'admin'; END IF;
  RETURN coalesce((SELECT role FROM app_private.user_roles WHERE user_id=actor),'pending');
END $$;

CREATE OR REPLACE FUNCTION public.set_user_role(p_user_id uuid,p_role text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT coalesce(public.is_admin(),false) OR public.current_user_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'オーナーの承認が必要です';
  END IF;
  IF p_user_id=auth.uid() OR p_role IS NULL OR p_role NOT IN ('admin','employee','blocked') OR
    NOT EXISTS (SELECT 1 FROM auth.users u JOIN auth.identities i ON i.user_id=u.id
      WHERE u.id=p_user_id AND u.email_confirmed_at IS NOT NULL AND i.provider='google') THEN
    RAISE EXCEPTION '対象のGoogleアカウントと権限を確認してください';
  END IF;
  INSERT INTO app_private.user_roles(user_id,role,updated_by) VALUES(p_user_id,p_role,auth.uid())
    ON CONFLICT(user_id) DO UPDATE SET role=excluded.role,updated_at=now(),updated_by=auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.list_app_users() RETURNS TABLE(user_id uuid,email text,role text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF public.current_user_role() IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION '管理者権限が必要です'; END IF;
  RETURN QUERY SELECT u.id,u.email::text,
    CASE WHEN u.id=auth.uid() AND public.is_admin() THEN 'admin' ELSE coalesce(r.role,'pending') END
    FROM auth.users u LEFT JOIN app_private.user_roles r ON r.user_id=u.id
    WHERE u.email_confirmed_at IS NOT NULL AND EXISTS(SELECT 1 FROM auth.identities i WHERE i.user_id=u.id AND i.provider='google')
      AND (public.is_admin() OR r.role='employee')
    ORDER BY u.email;
END $$;

-- Keep all existing row-level restrictions, including document ownership.
DO $policies$
DECLARE tbl record;
BEGIN
  FOR tbl IN SELECT c.relname,c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p')
    AND has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')
  LOOP
    IF NOT tbl.relrowsecurity THEN RAISE EXCEPTION 'Expected RLS on %',tbl.relname; END IF;
    EXECUTE format('CREATE POLICY approved_business_access ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT public.current_user_role()) IN (''admin'',''employee''))
      WITH CHECK ((SELECT public.current_user_role()) IN (''admin'',''employee''))',tbl.relname);
    EXECUTE format('CREATE POLICY deny_anonymous_access ON public.%I AS RESTRICTIVE FOR ALL TO anon USING (false) WITH CHECK (false)',tbl.relname);
  END LOOP;
END $policies$;

-- SECURITY DEFINER business routines can bypass RLS. Check access before their first statement.
DO $guards$
DECLARE fn record; definition text; revised text;
BEGIN
  FOR fn IN SELECT p.oid,p.proname FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid
    JOIN pg_language l ON l.oid=p.prolang
    WHERE n.nspname IN ('public','app_private') AND p.prosecdef AND l.lanname='plpgsql'
      AND p.prorettype<>'trigger'::regtype AND has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND p.proname NOT IN ('current_user_role','list_app_users','set_user_role')
  LOOP
    definition:=pg_get_functiondef(fn.oid);
    revised:=regexp_replace(definition,'\mBEGIN\M',
      $guard$BEGIN
  IF coalesce(public.current_user_role(),'') NOT IN ('admin','employee') THEN
    RAISE EXCEPTION 'ログイン承認が必要です' USING ERRCODE='42501';
  END IF;$guard$,'i');
    IF definition=revised THEN RAISE EXCEPTION 'Unexpected function: %',fn.proname; END IF;
    EXECUTE revised;
  END LOOP;
END $guards$;
NOTIFY pgrst,'reload schema';
