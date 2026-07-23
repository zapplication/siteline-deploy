# SiteLine — PWA Frontend (MVP Scaffold)

A mobile-first PWA for job-site team communication: shared site feeds (chat + files),
1:1 chat, and (next) calls + AI meeting minutes.

## What's included
- **Magic-link login** (Supabase Auth) — no passwords for field crews
- **Site list** — shows job sites the logged-in user is assigned to (via `site_members`)
- **Site feed** — real-time shared chat per site, with text + file/photo sharing,
  inline "Meeting minutes" cards from recorded calls, and "Daily log" cards
  from voice notes
- **Tasks tab** — per-site checklist with progress bar, assignee, due date,
  filter by open/done. Action items from AI meeting minutes are auto-added
  as tasks (tagged "From minutes") and assigned to the named crew member.
  Assignees get a push notification when a task is created for them.
  person (via `message_mentions`); the 🚨 toggle marks a message urgent
- **Read receipts** — "Seen by N" shown under your own messages once other
  site members have viewed them
- **Daily logs** — tap 🎙️ to record a voice note; it's transcribed and
  summarized (progress / issues / next steps) via the `process-daily-log`
  Edge Function, reusing the same Whisper + Claude pattern as call minutes
- **1:1 chat (DMs)** — same messaging model, `recipient_id` instead of `site_id`
- **Calls** — LiveKit-powered 1:1 and site calls, with:
  - Token issuance via `livekit-token` Edge Function
  - Recording via `start-recording` Edge Function (LiveKit Egress -> S3)
  - `process-call-recording` Edge Function: transcribes the recording and
    generates structured minutes via Claude (reusing the SiteCheck prompt
    approach), triggered by a LiveKit Egress webhook
- **Admin page** — create job sites, invite team members (magic-link), assign
  crew to sites, archive sites
- PWA setup (installable on phones, app-like experience)

## Setup

1. Install dependencies:
   ```
   npm install
   ```

2. Create a Supabase project, run in the SQL editor (in order):
   - `sql/schema.sql` (from the siteline docs/sql package)
   - `sql/auth_trigger.sql` (auto-creates a profile row for new users)
   - `sql/push_subscriptions.sql` (push notification subscriptions)
   - `sql/tasks.sql` (tasks table + RLS)

3. Bootstrap your first company + admin user:
   - Insert a row into `companies` manually
   - Sign up as the first user via the app's login screen
   - In the `profiles` table, set that user's `company_id` and `role = 'admin'`
   - From then on, that admin can invite others via the Admin page, which
     passes `company_id` automatically

4. Create a Storage bucket called `site-files` (public or with signed URLs,
   depending on your privacy needs).

5. Set up LiveKit Cloud:
   - Create a project, get API key/secret and the wss:// URL
   - Deploy Edge Functions:
     ```
     supabase functions deploy livekit-token
     supabase functions deploy start-recording
     supabase functions deploy process-call-recording
     supabase functions deploy process-daily-log
     supabase functions deploy send-push
     supabase functions deploy notify-message
     supabase functions deploy translate-message
     ```
   - Set secrets: `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_URL`,
     S3 bucket credentials for recordings, `OPENAI_API_KEY` (Whisper),
     `ANTHROPIC_API_KEY` (minutes + translation), `VAPID_PUBLIC_KEY`,
     `VAPID_PRIVATE_KEY`, `VAPID_CONTACT`
   - Point a LiveKit Egress webhook to your deployed `process-call-recording`
     function URL

6. Create a `.env` file:
   ```
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```

7. Run locally:
   ```
   npm run dev
   ```

## Not yet built (next steps)
- Group chat (Phase 2)
- App icons (icon-192.png, icon-512.png) for PWA manifest
- Mention badge/inbox (rows exist in `message_mentions`, UI not yet built)

## Push notification setup
1. Generate VAPID keys: `npx web-push generate-vapid-keys`
2. Add to `.env`: `VITE_VAPID_PUBLIC_KEY=...`
3. Set Edge Function secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
   `VAPID_CONTACT` (e.g. `mailto:you@siteline.co.za`)
4. Deploy: `supabase functions deploy send-push notify-message`
5. Run `sql/push_subscriptions.sql` in Supabase SQL editor
6. Wire a Supabase Database Webhook: Table `messages`, Event `INSERT`,
   HTTP POST to `notify-message` function URL

## Translation setup
1. Deploy: `supabase functions deploy translate-message`
2. The translate button appears on all incoming messages in site feeds.
   Supported languages: English, Afrikaans, Zulu, Xhosa, Sesotho, Tswana.
   Translations are cached in `message_translations` — repeated requests
   for the same message+language are served from cache.

## Notes
- Realtime updates use Supabase's `postgres_changes` subscriptions — works out
  of the box once RLS policies (in schema.sql) are applied.
- File uploads go to Supabase Storage bucket `site-files`, referenced via the
  `files` table.
- See `docs/calls.md` for full detail on the recording -> transcript -> AI
  minutes pipeline.
