// Supabase Edge Function: send-push
// Deploy with: supabase functions deploy send-push
//
// Called internally by other Edge Functions (process-call-recording,
// process-daily-log) or triggered by a Postgres webhook on message insert.
//
// body: {
//   userIds: string[],   // profile IDs to notify
//   title: string,
//   body: string,
//   url: string,         // deep link e.g. /site/<siteId>
//   tag?: string         // collapse key
// }
//
// Secrets required: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_CONTACT,
// SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js'
import webpush from 'npm:web-push'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL'),
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
)

webpush.setVapidDetails(
  Deno.env.get('VAPID_CONTACT'), // e.g. mailto:you@yoursite.com
  Deno.env.get('VAPID_PUBLIC_KEY'),
  Deno.env.get('VAPID_PRIVATE_KEY')
)

serve(async (req) => {
  try {
    const { userIds, title, body, url, tag } = await req.json()
    if (!userIds?.length) return new Response('no userIds', { status: 400 })

    // Look up push subscriptions for these users
    const { data: subs } = await supabase
      .from('push_subscriptions')
      .select('user_id, subscription')
      .in('user_id', userIds)

    const payload = JSON.stringify({ title, body, url: url || '/', tag })

    const results = await Promise.allSettled(
      (subs || []).map(async (row) => {
        const sub = JSON.parse(row.subscription)
        await webpush.sendNotification(sub, payload)
      })
    )

    const failed = results.filter((r) => r.status === 'rejected').length
    return new Response(
      JSON.stringify({ sent: results.length - failed, failed }),
      { headers: { 'Content-Type': 'application/json' } }
    )
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 })
  }
})
