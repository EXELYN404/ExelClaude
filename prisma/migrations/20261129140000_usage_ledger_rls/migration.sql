-- The usage ledger is written and read only by the server through Prisma.
-- Supabase exposes every public table through PostgREST with the anon key, so
-- without RLS any visitor could read all accounts' usage rows. RLS with no
-- policies denies anon/authenticated; Prisma connects as the owner and is not
-- subject to these policies.
ALTER TABLE "llm_usage_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE "llm_usage_events" FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON TABLE "_prisma_migrations" FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
