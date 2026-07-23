# SiteLine — Claude Code Briefing

## What this is
SiteLine is a mobile-first PWA for field teams (construction, HVAC, electrical)
to communicate around job sites. Think "WhatsApp organised by job site, with AI
meeting minutes." Built on React + Vite + Supabase + LiveKit.

## Your job
Wire up the full scaffold to a live Supabase project, fix any issues, and get
it running locally (then deployable to Vercel/Netlify).

---

## Step 1 — Environment setup

1. Run `npm install` in the project root.
2. Create a `.env` file at the root with these values (I'll fill them in):
   ```
   VITE_SUPABASE_URL=
   VITE_SUPABASE_ANON_KEY=
   VITE_VAPID_PUBLIC_KEY=
   ```
3. Check for any missing dependencies or version conflicts and fix them.

---

## Step 2 — Supabase database

Run these SQL files in order in the Supabase SQL editor
(Dashboard → SQL Editor → New query):

1. `sql/schema.sql` — all tables, indexes, RLS policies
2. `sql/auth_trigger.sql` — auto-creates `profiles` row on signup
3. `sql/push_subscriptions.sql` — push notification subscriptions

After running, verify these tables exist:
`companies`, `profiles`, `sites`, `site_members`, `messages`, `files`,
`calls`, `daily_logs`, `message_mentions`, `message_reads`,
`message_translations`, `push_subscriptions`

---

## Step 3 — Supabase Storage

In the Supabase dashboard (Storage tab), create a bucket called `site-files`.
Set it to public (or configure signed URLs — public is fine for MVP).

---

## Step 4 — Bootstrap first company + admin user

1. In Supabase SQL editor, insert the first company:
   ```sql
   insert into companies (name) values ('Your Company Name') returning id;
   ```
   Copy the returned UUID.

2. Open the app locally (`npm run dev`), sign in with your email.

3. Back in SQL editor, update your profile:
   ```sql
   update profiles
   set company_id = '<paste UUID here>', role = 'admin'
   where id = (select id from auth.users where email = 'your@email.com');
   ```

---

## Step 5 — LiveKit setup

1. Create a LiveKit Cloud project at https://cloud.livekit.io
2. Note the API Key, API Secret, and WSS URL (wss://your-project.livekit.cloud)
3. Deploy Edge Functions with the Supabase CLI:
   ```bash
   npx supabase functions deploy livekit-token
   npx supabase functions deploy start-recording
   npx supabase functions deploy process-call-recording
   npx supabase functions deploy process-daily-log
   npx supabase functions deploy send-push
   npx supabase functions deploy notify-message
   npx supabase functions deploy translate-message
   ```
4. Set Edge Function secrets:
   ```bash
   npx supabase secrets set LIVEKIT_API_KEY=...
   npx supabase secrets set LIVEKIT_API_SECRET=...
   npx supabase secrets set LIVEKIT_URL=wss://...
   npx supabase secrets set ANTHROPIC_API_KEY=...
   npx supabase secrets set OPENAI_API_KEY=...
   npx supabase secrets set VAPID_PUBLIC_KEY=...
   npx supabase secrets set VAPID_PRIVATE_KEY=...
   npx supabase secrets set VAPID_CONTACT=mailto:you@yoursite.com
   ```
   (Generate VAPID keys with: `npx web-push generate-vapid-keys`)

5. S3 bucket for call recordings (use any S3-compatible provider — Cloudflare
   R2 is cheapest for SA):
   ```bash
   npx supabase secrets set S3_ACCESS_KEY=...
   npx supabase secrets set S3_SECRET_KEY=...
   npx supabase secrets set S3_BUCKET=...
   npx supabase secrets set S3_REGION=...
   ```

---

## Step 6 — Webhooks

In Supabase dashboard → Database → Webhooks:

1. **notify-message**: Table `messages`, Event `INSERT`,
   URL: `https://<project-ref>.supabase.co/functions/v1/notify-message`

In LiveKit Cloud dashboard → Webhooks:

2. **process-call-recording**: Event `egress_ended`,
   URL: `https://<project-ref>.supabase.co/functions/v1/process-call-recording`

---

## Step 7 — Run and verify

```bash
npm run dev
```

Test this flow end-to-end:
- [ ] Sign in via magic link
- [ ] Admin page loads (after bootstrapping company/role above)
- [ ] Create a job site
- [ ] Invite a second user
- [ ] Assign both to the site
- [ ] Send a message in the site feed — appears in real time
- [ ] Send a file/photo
- [ ] Start a call — LiveKit room opens
- [ ] Check calls table in Supabase for a row

---

## Known issues to watch for

- **RLS errors**: if queries return empty unexpectedly, check that the user's
  `profiles.company_id` is set and that `site_members` rows exist.
- **Realtime not firing**: ensure Replication is enabled for the `messages`
  table in Supabase (Database → Replication → toggle `messages`).
- **LiveKit CORS**: the `livekit-token` Edge Function may need a CORS header
  if called from localhost — add `Access-Control-Allow-Origin: *` to the
  response headers during dev.
- **Push on iOS**: Web Push on iOS requires iOS 16.4+ and the app to be
  installed to home screen first.

---

## File structure reference
```
src/
  pages/
    Login.jsx          Magic-link auth
    SiteList.jsx       Home screen — user's active sites
    SiteFeed.jsx       Site chat + files + minutes + daily logs + calls
    Contacts.jsx       Team member list for 1:1 DMs
    DirectMessage.jsx  1:1 chat + file sharing
    CallScreen.jsx     LiveKit video/audio room
    Admin.jsx          Create sites, invite crew, assign members
  components/
    BottomNav.jsx      Sites / Team / Admin tabs
  lib/
    supabaseClient.js  Supabase client init
    push.js            PWA push subscription registration
    translate.js       Message translation helper
  App.jsx              Routes + auth guard
  App.css              All styles

supabase/functions/
  livekit-token/       Mint LiveKit access tokens
  start-recording/     Start LiveKit Egress recording
  process-call-recording/  Webhook: recording → transcript → AI minutes
  process-daily-log/   Voice note → transcript → daily summary
  send-push/           Send Web Push to user subscriptions
  notify-message/      DB webhook: new message → push notifications
  translate-message/   Translate message via Claude, cache result

sql/
  schema.sql           Full DB schema + RLS
  auth_trigger.sql     Auto-create profile on signup
  push_subscriptions.sql  Push sub table
```
