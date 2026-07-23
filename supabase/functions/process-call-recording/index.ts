// Supabase Edge Function: process-call-recording
// Deploy with: supabase functions deploy process-call-recording
//
// Configure this URL as a LiveKit webhook endpoint (Egress events).
// When egress_ended fires with status COMPLETE, this function:
//   1. Locates the recording file (S3 URL)
//   2. Sends it to a speech-to-text service for transcription
//   3. Sends the transcript to Claude using the SiteCheck minutes prompt
//   4. Writes transcript + structured minutes back to the `calls` row
//
// Requires secrets: SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL,
// ANTHROPIC_API_KEY, and your STT provider's API key (e.g. OPENAI_API_KEY
// for Whisper, or ASSEMBLYAI_API_KEY).

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL'),
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
)

// Reuse the SiteCheck "structured minutes" prompt — adapted for call transcripts.
const MINUTES_PROMPT = `You are generating meeting minutes from a transcript of a
job-site call. Read the transcript and return ONLY valid JSON with this shape:

{
  "summary": "2-3 sentence overview of what was discussed",
  "decisions": ["decision 1", "decision 2"],
  "action_items": [
    { "task": "description", "owner": "name if mentioned, else null", "due": "date if mentioned, else null" }
  ]
}

Transcript:
`

async function transcribeAudio(fileUrl) {
  // Example using OpenAI Whisper API. Swap for AssemblyAI if preferred.
  const audioRes = await fetch(fileUrl)
  const audioBlob = await audioRes.blob()

  const form = new FormData()
  form.append('file', audioBlob, 'recording.mp4')
  form.append('model', 'whisper-1')

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('OPENAI_API_KEY')}` },
    body: form,
  })
  const data = await res.json()
  return data.text
}

async function generateMinutes(transcript) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': Deno.env.get('ANTHROPIC_API_KEY'),
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 1000,
      messages: [{ role: 'user', content: MINUTES_PROMPT + transcript }],
    }),
  })
  const data = await res.json()
  const text = data.content?.[0]?.text || '{}'
  // Strip potential markdown fences before parsing
  const clean = text.replace(/```json|```/g, '').trim()
  return JSON.parse(clean)
}

serve(async (req) => {
  try {
    const payload = await req.json()

    // LiveKit egress webhook shape: { event, egressInfo: { egressId, fileResults, ... } }
    if (payload.event !== 'egress_ended') {
      return new Response('ignored', { status: 200 })
    }

    const fileUrl = payload.egressInfo?.fileResults?.[0]?.location
    const filepath = payload.egressInfo?.fileResults?.[0]?.filename || ''
    // filepath format: recordings/<callId>.mp4
    const callId = filepath.split('/').pop()?.replace('.mp4', '')

    if (!callId || !fileUrl) {
      return new Response('missing callId or fileUrl', { status: 400 })
    }

    // 1. Save recording URL immediately
    await supabase.from('calls').update({ recording_url: fileUrl }).eq('id', callId)

    // 2. Transcribe
    const transcript = await transcribeAudio(fileUrl)

    // 3. Generate structured minutes
    const minutes = await generateMinutes(transcript)

    // 4. Write back
    await supabase
      .from('calls')
      .update({
        transcript,
        minutes,
        minutes_generated_at: new Date().toISOString(),
      })
      .eq('id', callId)

    // 5. Auto-create tasks from action items
    if (minutes.action_items?.length > 0) {
      // Get call's site_id and created_by to attach tasks
      const { data: call } = await supabase
        .from('calls')
        .select('site_id, participants')
        .eq('id', callId)
        .single()

      if (call?.site_id) {
        // Try to match action item owner names to site member profiles
        const { data: members } = await supabase
          .from('site_members')
          .select('profiles(id, full_name)')
          .eq('site_id', call.site_id)
        const profiles = (members || []).map((m) => m.profiles).filter(Boolean)

        const taskRows = minutes.action_items.map((item) => {
          // Simple name match — first name match is enough for field crews
          const matched = item.owner
            ? profiles.find((p) =>
                p.full_name.toLowerCase().startsWith(item.owner.toLowerCase())
              )
            : null

          return {
            site_id: call.site_id,
            created_by: call.participants?.[0] || null,
            assigned_to: matched?.id || null,
            title: item.task,
            due_date: item.due || null,
            source: 'minutes',
            call_id: callId,
            status: 'open',
          }
        })

        await supabase.from('tasks').insert(taskRows)

        // Notify assigned crew members
        const assignedIds = taskRows
          .map((t) => t.assigned_to)
          .filter(Boolean)

        if (assignedIds.length > 0) {
          await supabase.functions.invoke('send-push', {
            body: {
              userIds: assignedIds,
              title: 'New task assigned',
              body: `You have been assigned a task from a site meeting.`,
              url: `/site/${call.site_id}`,
              tag: `tasks-${call.site_id}`,
            },
          })
        }
      }
    }

    return new Response('ok', { status: 200 })
  } catch (err) {
    console.error(err)
    return new Response(JSON.stringify({ error: err.message }), { status: 500 })
  }
})
