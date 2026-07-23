// Supabase Edge Function: notify-message
// Deploy with: supabase functions deploy notify-message
//
// Wire this as a Supabase Database Webhook:
//   Table: messages | Event: INSERT | HTTP POST -> this function URL
//
// On each new message:
//   - For site messages: notify all site members except the sender
//   - For 1:1 DMs: notify the recipient
//   - If message has @mentions with is_urgent: prefix title with 🚨
//
// Secrets: SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL
// (send-push is called internally and handles VAPID)

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL'),
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
)

serve(async (req) => {
  try {
    const { record } = await req.json() // Supabase webhook payload
    const msg = record

    let recipientIds = []
    let deepLink = '/'
    let notifBody = msg.content || 'New message'
    if (notifBody.length > 80) notifBody = notifBody.slice(0, 77) + '...'

    // Get sender name
    const { data: sender } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', msg.sender_id)
      .single()
    const senderName = sender?.full_name || 'Someone'

    if (msg.site_id) {
      // Site message -> notify all site members except sender
      deepLink = `/site/${msg.site_id}`
      const { data: members } = await supabase
        .from('site_members')
        .select('user_id')
        .eq('site_id', msg.site_id)
        .neq('user_id', msg.sender_id)
      recipientIds = (members || []).map((m) => m.user_id)
    } else if (msg.recipient_id) {
      // DM -> notify recipient only
      recipientIds = [msg.recipient_id]
      deepLink = `/dm/${msg.sender_id}`
    }

    if (!recipientIds.length) return new Response('no recipients', { status: 200 })

    // Check for urgent mention
    const isUrgent = msg.content?.startsWith('🚨')
    const title = isUrgent
      ? `🚨 Urgent from ${senderName}`
      : `${senderName} on SiteLine`

    // Delegate to send-push function
    const { error } = await supabase.functions.invoke('send-push', {
      body: { userIds: recipientIds, title, body: notifBody, url: deepLink, tag: msg.site_id || msg.recipient_id },
    })

    if (error) console.error('send-push error:', error)
    return new Response('ok', { status: 200 })
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 })
  }
})
