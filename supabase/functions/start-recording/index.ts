// Supabase Edge Function: start-recording
// Deploy with: supabase functions deploy start-recording
// Requires same LIVEKIT_API_KEY / LIVEKIT_API_SECRET / LIVEKIT_URL secrets,
// plus storage config for egress output (S3 or GCP bucket credentials).
//
// Call this right after the room is created (e.g. from CallScreen once
// the first participant joins) with { room, callId }.

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { EgressClient, EncodedFileType } from 'npm:livekit-server-sdk'

serve(async (req) => {
  try {
    const { room, callId } = await req.json()

    const apiKey = Deno.env.get('LIVEKIT_API_KEY')
    const apiSecret = Deno.env.get('LIVEKIT_API_SECRET')
    const livekitHost = Deno.env.get('LIVEKIT_URL').replace('wss://', 'https://')

    const egress = new EgressClient(livekitHost, apiKey, apiSecret)

    // Room Composite Recording -> writes to S3 (configure bucket/creds via env)
    const info = await egress.startRoomCompositeEgress(room, {
      file: {
        fileType: EncodedFileType.MP4,
        filepath: `recordings/${callId}.mp4`,
        s3: {
          accessKey: Deno.env.get('S3_ACCESS_KEY'),
          secret: Deno.env.get('S3_SECRET_KEY'),
          bucket: Deno.env.get('S3_BUCKET'),
          region: Deno.env.get('S3_REGION'),
        },
      },
    })

    // Store the egress ID so the webhook can match it back to the call
    return new Response(JSON.stringify({ egressId: info.egressId }), {
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
})
