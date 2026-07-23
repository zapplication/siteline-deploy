// Supabase Edge Function: translate-message
// Deploy with: supabase functions deploy translate-message
// body: { messageId, content, targetLang }
// Returns: { translation: string }
// Secrets: ANTHROPIC_API_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL'),
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
)

const LANG_NAMES = {
  en: 'English', af: 'Afrikaans', zu: 'Zulu',
  xh: 'Xhosa', st: 'Sesotho', tn: 'Tswana',
}

serve(async (req) => {
  try {
    const { messageId, content, targetLang } = await req.json()
    if (!content || !targetLang) {
      return new Response('content and targetLang required', { status: 400 })
    }

    const langName = LANG_NAMES[targetLang] || targetLang

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': Deno.env.get('ANTHROPIC_API_KEY'),
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 400,
        messages: [{
          role: 'user',
          content: `Translate the following message to ${langName}. Return ONLY the translated text, nothing else.\n\nMessage: ${content}`,
        }],
      }),
    })

    const data = await res.json()
    const translation = data.content?.[0]?.text?.trim()
    if (!translation) {
      return new Response(JSON.stringify({ error: 'no translation' }), { status: 500 })
    }

    // Cache in message_translations
    if (messageId) {
      await supabase.from('message_translations').upsert(
        { message_id: messageId, language_code: targetLang, translated_content: translation },
        { onConflict: 'message_id,language_code', ignoreDuplicates: true }
      )
    }

    return new Response(
      JSON.stringify({ translation }),
      { headers: { 'Content-Type': 'application/json' } }
    )
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 })
  }
})
