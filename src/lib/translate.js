// src/lib/translate.js
// Translates a message using Claude API, caches in message_translations.
// Supported SA language codes: en, af, zu, xh, st, tn, ts, ve, nr, nso, ss

import { supabase } from './supabaseClient'

export const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'af', label: 'Afrikaans' },
  { code: 'zu', label: 'Zulu' },
  { code: 'xh', label: 'Xhosa' },
  { code: 'st', label: 'Sesotho' },
  { code: 'tn', label: 'Tswana' },
]

export async function translateMessage(messageId, content, targetLang) {
  // Check cache first
  const { data: cached } = await supabase
    .from('message_translations')
    .select('translated_content')
    .eq('message_id', messageId)
    .eq('language_code', targetLang)
    .maybeSingle()

  if (cached?.translated_content) return cached.translated_content

  // Call Claude API directly from the client (anon key is safe here —
  // the Anthropic API key is NOT exposed; this goes through a proxy
  // Edge Function in production. For simplicity in dev, use the Edge Function.)
  const { data, error } = await supabase.functions.invoke('translate-message', {
    body: { messageId, content, targetLang },
  })

  if (error || !data?.translation) return null
  return data.translation
}
