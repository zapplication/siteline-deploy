// Supabase Edge Function: livekit-token
// Deploy with: supabase functions deploy livekit-token
// Set secrets: supabase secrets set LIVEKIT_API_KEY=... LIVEKIT_API_SECRET=... LIVEKIT_URL=wss://your-project.livekit.cloud
//
// This function issues a short-lived LiveKit access token for the
// requesting user to join a given room. Keep the API secret server-side only.

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { AccessToken } from 'npm:livekit-server-sdk'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

serve(async (req) => {
  // CORS preflight (browser sends this before the POST from localhost)
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { room, identity } = await req.json()

    if (!room || !identity) {
      return json({ error: 'room and identity required' }, 400)
    }

    const apiKey = Deno.env.get('LIVEKIT_API_KEY')
    const apiSecret = Deno.env.get('LIVEKIT_API_SECRET')
    const livekitUrl = Deno.env.get('LIVEKIT_URL')

    if (!apiKey || !apiSecret || !livekitUrl) {
      return json({ error: 'LiveKit secrets not configured on the server' }, 500)
    }

    const at = new AccessToken(apiKey, apiSecret, { identity })
    at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true })

    const token = await at.toJwt()

    return json({ token, url: livekitUrl })
  } catch (err) {
    return json({ error: err.message }, 500)
  }
})
