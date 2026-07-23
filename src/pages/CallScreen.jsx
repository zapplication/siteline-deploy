import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  LiveKitRoom,
  VideoConference,
} from '@livekit/components-react'
import '@livekit/components-styles'
import { supabase } from '../lib/supabaseClient'

// LiveKit token must be issued by your backend (Supabase Edge Function),
// never generate it client-side (requires the API secret).
// Expected Edge Function: POST /functions/v1/livekit-token
// body: { room, identity } -> { token, url }

export default function CallScreen() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const roomName = params.get('room') // e.g. `site-<siteId>` or `dm-<userA>-<userB>`
  const siteId = params.get('siteId') || null

  const [token, setToken] = useState(null)
  const [serverUrl, setServerUrl] = useState(null)
  const [callId, setCallId] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    const setup = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      // 1. Get a LiveKit access token from our Edge Function
      const { data, error: fnError } = await supabase.functions.invoke('livekit-token', {
        body: { room: roomName, identity: user.id },
      })
      if (fnError) {
        setError(fnError.message)
        return
      }
      setToken(data.token)
      setServerUrl(data.url)

      // 2. Create a `calls` row to track this call (for recording/transcript later)
      const { data: call, error: callError } = await supabase
        .from('calls')
        .insert({
          site_id: siteId,
          participants: [user.id], // additional participants added as they join, in app layer
        })
        .select()
        .single()
      if (!callError) setCallId(call.id)
      // 3. Start recording (server-side egress)
      if (call?.id) {
        await supabase.functions.invoke('start-recording', {
          body: { room: roomName, callId: call.id },
        })
      }
    }
    setup()
  }, [roomName, siteId])

  const handleDisconnect = async () => {
    if (callId) {
      await supabase
        .from('calls')
        .update({ ended_at: new Date().toISOString() })
        .eq('id', callId)
      // Recording (if started via LiveKit Egress) and transcript/minutes
      // generation are triggered server-side - see docs/calls.md
    }
    navigate(-1)
  }

  if (error) return <div className="error">Call error: {error}</div>
  if (!token || !serverUrl) return <div className="loading">Connecting...</div>

  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      video={true}
      audio={true}
      onDisconnected={handleDisconnect}
      data-lk-theme="default"
      style={{ height: '100vh' }}
    >
      <VideoConference />
    </LiveKitRoom>
  )
}
