-- Every application query runs as sos_app, which cannot bypass RLS. The owner (Neon: neondb_owner) can.
DO $$ BEGIN
  CREATE ROLE sos_app NOLOGIN NOBYPASSRLS;
EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
END $$;
--> statement-breakpoint
GRANT sos_app TO CURRENT_USER;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO sos_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sos_app;
--> statement-breakpoint
CREATE FUNCTION app_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.role', true), '') $$;
--> statement-breakpoint
CREATE FUNCTION app_user() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION app_org() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION app_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT app_role() IN ('system', 'super_admin') $$;
--> statement-breakpoint
DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t.tablename);
    EXECUTE format('CREATE POLICY admin_all ON public.%I USING (app_admin()) WITH CHECK (app_admin())', t.tablename);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE POLICY own_row ON users USING (id = app_user()) WITH CHECK (id = app_user());
--> statement-breakpoint
CREATE POLICY visible ON organizations FOR SELECT USING (status = 'verified' OR id IN (SELECT org_id FROM users WHERE id = app_user()));
--> statement-breakpoint
CREATE POLICY own_rows ON oauth_identities FOR SELECT USING (user_id = app_user());
--> statement-breakpoint
CREATE POLICY read_signals ON signals FOR SELECT USING (
  reporter_id = app_user() OR (app_role() = 'org' AND (status = 'PENDING' OR claimed_by_org_id = app_org()))
);
--> statement-breakpoint
CREATE POLICY report_signal ON signals FOR INSERT WITH CHECK (reporter_id = app_user() AND status = 'PENDING' AND claimed_by_org_id IS NULL);
--> statement-breakpoint
CREATE POLICY org_work ON signals FOR UPDATE
  USING (app_role() = 'org' AND (claimed_by_org_id = app_org() OR (claimed_by_org_id IS NULL AND status = 'PENDING')))
  WITH CHECK (app_role() = 'org' AND (claimed_by_org_id = app_org() OR (claimed_by_org_id IS NULL AND status = 'PENDING')));
--> statement-breakpoint
CREATE POLICY read_scans ON scans FOR SELECT USING (user_id = app_user() OR EXISTS (SELECT 1 FROM signals s WHERE s.id = signal_id));
--> statement-breakpoint
CREATE POLICY add_scan ON scans FOR INSERT WITH CHECK (user_id = app_user());
--> statement-breakpoint
CREATE POLICY change_scan ON scans FOR UPDATE USING (user_id = app_user()) WITH CHECK (user_id = app_user());
--> statement-breakpoint
CREATE POLICY read_logs ON rescue_logs FOR SELECT USING (EXISTS (SELECT 1 FROM signals s WHERE s.id = signal_id));
--> statement-breakpoint
CREATE POLICY add_log ON rescue_logs FOR INSERT WITH CHECK (
  app_role() = 'org' AND org_id = app_org() AND user_id = app_user()
  AND EXISTS (SELECT 1 FROM signals s WHERE s.id = signal_id AND s.claimed_by_org_id = app_org())
);
--> statement-breakpoint
CREATE POLICY append_audit ON audit_logs FOR INSERT WITH CHECK (actor_id = app_user());
--> statement-breakpoint
CREATE POLICY own_keys ON idempotency_keys USING (user_id = app_user()) WITH CHECK (user_id = app_user());
--> statement-breakpoint
CREATE POLICY read_all ON system_settings FOR SELECT USING (true);
--> statement-breakpoint
CREATE POLICY read_all ON policy_versions FOR SELECT USING (true);
--> statement-breakpoint
CREATE POLICY read_all ON oblasts FOR SELECT USING (true);
--> statement-breakpoint
CREATE POLICY read_all ON municipalities FOR SELECT USING (true);
--> statement-breakpoint
CREATE VIEW v_signal_queue WITH (security_invoker = true) AS
  SELECT s.id, s.reporter_id, s.status, s.condition, s.species, s.urgency, s.lat, s.lng, s.oblast, s.city,
         s.outside_bulgaria, s.claimed_by_org_id, o.name AS claimed_by_org_name, s.created_at
  FROM signals s LEFT JOIN organizations o ON o.id = s.claimed_by_org_id;
--> statement-breakpoint
CREATE VIEW v_public_stats WITH (security_invoker = true) AS
  SELECT count(*) FILTER (WHERE status <> 'REJECTED')::int AS total,
         count(*) FILTER (WHERE status = 'RESOLVED')::int AS resolved
  FROM signals;
--> statement-breakpoint
GRANT SELECT ON v_signal_queue, v_public_stats TO sos_app;
