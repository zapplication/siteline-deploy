// src/lib/push.js
// Registers the service worker and subscribes the user to Web Push.
// Stores the subscription in Supabase `push_subscriptions` table.
// Call `subscribeToPush(userId)` after login.

import { supabase } from './supabaseClient'

// Generate this VAPID key pair once with: npx web-push generate-vapid-keys
// Set VITE_VAPID_PUBLIC_KEY in your .env
const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)))
}

export async function subscribeToPush(userId) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return

  try {
    const reg = await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready

    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return

    const subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    })

    // Upsert into Supabase so the backend can look up subscriptions by user
    await supabase.from('push_subscriptions').upsert(
      {
        user_id: userId,
        subscription: JSON.stringify(subscription),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    )
  } catch (err) {
    console.error('Push subscription failed:', err)
  }
}
