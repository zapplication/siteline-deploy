// Supabase Edge Function: process-daily-log
// Deploy with: supabase functions deploy process-daily-log
// Called from the client right after a voice note is uploaded.
// body: { logId, audioUrl }
//
// Requires secrets: SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL,
// OPENAI_API_KEY (Whisper), ANTHROPIC_API_KEY (Claude)

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL'),
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
)

const LOG_PROMPT = `You are summarizing a site worker's end-of-day voice update.
Read the transcript and return ONLY valid JSON with this shape:

{
  "progress": "1-2 sentence summary of progress made",
  "issues": ["issue 1", "issue 2"],
  "next_steps": ["next step 1", "next step 2"]
}

If a section has nothing relevant, return an empty array or empty string.

Transcript:
`

async function transcribeAudio(fileUrl) {
  const audioRes = await fetch(fileUrl)
  const audioBlob = await audioRes.blob()

  const form = new FormData()
  form.append('file', audioBlob, 'note.webm')
  form.append('model', 'whisper-1')

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('OPENAI_API_KEY')}` },
    body: form,
  })
  const data = await res.json()
  return data.text
}

async function generateSummary(transcript) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': Deno.env.get('ANTHROPIC_API_KEY'),
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 600,
      messages: [{ role: 'user', content: LOG_PROMPT + transcript }],
    }),
  })
  const data = await res.json()
  const text = data.content?.[0]?.text || '{}'
  const clean = text.replace(/```json|```/g, '').trim()
  return JSON.parse(clean)
}

serve(async (req) => {
  try {
    const { logId, audioUrl } = await req.json()
    if (!logId || !audioUrl) {
      return new Response('logId and audioUrl required', { status: 400 })
    }

    const transcript = await transcribeAudio(audioUrl)
    const summary = await generateSummary(transcript)

    await supabase
      .from('daily_logs')
      .update({ transcript, summary })
      .eq('id', logId)

    return new Response('ok', { status: 200 })
  } catch (err) {
    console.error(err)
    return new Response(JSON.stringify({ error: err.message }), { status: 500 })
  }
})
