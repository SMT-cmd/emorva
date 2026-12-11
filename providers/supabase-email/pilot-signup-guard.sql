-- Supabase Postgres only. Creating these objects does not enable the hook.
BEGIN;

CREATE SCHEMA IF NOT EXISTS emorva_auth_private;
REVOKE ALL ON SCHEMA emorva_auth_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA emorva_auth_private TO supabase_auth_admin;

CREATE TABLE IF NOT EXISTS emorva_auth_private.pilot_signup_emails (
 email text PRIMARY KEY CHECK (email = pg_catalog.lower(pg_catalog.btrim(email)) AND length(email) BETWEEN 3 AND 254),
 expires_at timestamptz NOT NULL
);
ALTER TABLE emorva_auth_private.pilot_signup_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE emorva_auth_private.pilot_signup_emails FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT SELECT ON TABLE emorva_auth_private.pilot_signup_emails TO supabase_auth_admin;
DROP POLICY IF EXISTS auth_read_pilot_emails ON emorva_auth_private.pilot_signup_emails;
CREATE POLICY auth_read_pilot_emails ON emorva_auth_private.pilot_signup_emails
 FOR SELECT TO supabase_auth_admin USING (expires_at > pg_catalog.now());

CREATE OR REPLACE FUNCTION public.emorva_before_user_created(event jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path = ''
AS $$
 SELECT CASE WHEN event #>> '{user,app_metadata,provider}' = 'email'
  AND EXISTS (
    SELECT 1 FROM emorva_auth_private.pilot_signup_emails
    WHERE email = pg_catalog.lower(pg_catalog.btrim(event #>> '{user,email}'))
      AND expires_at > pg_catalog.now()
  )
 THEN '{}'::jsonb
 ELSE '{"error":{"http_code":403,"message":"New signups are not available for this account."}}'::jsonb
 END;
$$;

REVOKE ALL ON FUNCTION public.emorva_before_user_created(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.emorva_before_user_created(jsonb) TO supabase_auth_admin;
COMMIT;
