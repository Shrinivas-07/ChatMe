# Supabase Database Setup

1. Create a free Supabase project at https://supabase.com.
2. Open **SQL Editor** in your Supabase Dashboard and execute the migration files in order:
   1. `0001_initial_schema.sql`
   2. `0002_rls_policies.sql`
   3. `0003_seed_themes.sql`
3. Under **Authentication -> Providers -> Email**, keep Email/Password enabled. Optionally toggle email confirmation based on whether you want instant testing or strict email verification.
4. Copy your Project URL, Anon Key, Service Role Key, JWT Secret, and Connection String (Session/Transaction pooler URI) into `apps/server/.env` and `apps/web/.env`.
