# Calls: Recording, Transcript & AI Minutes

## Flow
1. User taps "Call" -> `CallScreen` requests a LiveKit token from the
   `livekit-token` Edge Function and connects to a room.
2. A `calls` row is created when the call starts (site_id set for site calls,
   null for 1:1 DMs).
3. **Recording**: trigger LiveKit Egress (Room Composite Recording) when the
   call starts. This is a server-side call to the LiveKit Egress API using
   your API key/secret — add this to the `livekit-token` function or a
   separate `start-recording` Edge Function. Egress writes the recording to
   S3 / GCS / Supabase Storage and returns a URL once finished.
4. On call end (`onDisconnected` in CallScreen), update `calls.ended_at` and
   stop egress (LiveKit can also auto-stop when the room empties).
5. **Transcript**: once the recording file is available, send the audio to a
   speech-to-text service (Whisper API or AssemblyAI). Store the result in
   `calls.transcript`.
6. **AI Minutes**: pass the transcript to the Claude API using the same
   prompt structure as SiteCheck's minutes generator. Store structured
   output (summary, decisions, action_items) in `calls.minutes` (jsonb) and
   set `minutes_generated_at`.

## Suggested implementation
Steps 3-6 are best run as a background job, not in the client:
- A Supabase Edge Function (`process-call-recording`) triggered by a
  webhook from LiveKit Egress when recording completes.
- That function: downloads/locates the recording -> calls STT -> calls
  Claude API with the SiteCheck minutes prompt -> writes transcript +
  minutes back to the `calls` row.

## Displaying minutes in the app
Once `calls.minutes` is populated, render it in the site feed as a system
message / card: "Meeting minutes available" with summary, decisions, and
action items — same card format used in SiteCheck.

## Cost notes
- LiveKit Egress (recording) is usage-based — check current LiveKit Cloud
  pricing for recording minutes vs WebRTC minutes (recording is typically
  priced separately from the free WebRTC tier).
- STT and Claude API costs are usage-based but low at MVP call volumes.
