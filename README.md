# ChatMe

End-to-end encrypted real-time chat web application built for 100% free-tier deployment (**Vercel + Render + Supabase**).

## Key Features
- **Zero-Plaintext Database (Client-Side E2EE):** Browser-side `ECDH P-256` identity keys + `AES-256-GCM` message & file encryption + `PBKDF2-SHA256` Recovery PIN key backup + `SHA-256` safety numbers.
- **Profile & `@username` System:** Email auth via Supabase, unique `@username` discovery, 14-day username change cooldown + history, and Message Requests inbox for non-contacts.
- **WhatsApp-Style Smooth History & Settings:** Bidirectional `seq_num` pagination with scroll anchoring, sticky floating date pill, Jump-to-Date calendar, delivery/read ticks respecting privacy toggles, replies, reactions, edit (15-min window), delete for me/everyone, starred messages, and local IndexedDB cache.
- **Custom Chat Theme Studio:** App-wide themes (Light, Dark, AMOLED, System) plus per-chat presets, custom gradients, doodle patterns, wallpaper uploads, bubble color/radius styling, and optional `"Sync for everyone"`.
- **Industry-Grade Account & History Center:** Normalized separate tables for active/revoked device sessions (browser, OS, masked IP, city/country), immutable `account_audit_logs` timeline, username change history, privacy matrix, and client-side decrypted `.json`/`.txt` data export.

## Local Development Setup

### 1. Supabase Setup
1. Create a project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, run in order:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_policies.sql`
   - `supabase/migrations/0003_seed_themes.sql`

### 2. Environment Variables
```bash
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.example apps/web/.env
```
Fill in your Supabase URL, keys, JWT secret, and Postgres connection string.

### 3. Install & Run
```bash
npm install
npm run build --workspace=@chatme/shared
npm run dev:server
# In a second terminal:
npm run dev:web
```

## Free-Tier Deployment
- **Supabase:** Hosted PostgreSQL, Auth, and Storage buckets (`avatars`, `wallpapers`, `encrypted-media`).
- **Render:** Import repo using `render.yaml` (`apps/server`). Set Supabase secrets & `CORS_ORIGIN` to your Vercel URL.
- **Vercel:** Import repo using `vercel.json` (`apps/web`). Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`, and `VITE_WS_URL` (both pointing to your Render URL).
