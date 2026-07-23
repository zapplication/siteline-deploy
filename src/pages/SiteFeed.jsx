import { useEffect, useState, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import { translateMessage, LANGUAGES } from '../lib/translate'
import TasksTab from '../components/TasksTab'
import FileAttachment from '../components/FileAttachment'

export default function SiteFeed() {
  const { siteId } = useParams()
  const navigate = useNavigate()
  const [site, setSite] = useState(null)
  const [messages, setMessages] = useState([])
  const [calls, setCalls] = useState([])
  const [dailyLogs, setDailyLogs] = useState([])
  const [readCounts, setReadCounts] = useState({}) // message_id -> count of others who read
  const [members, setMembers] = useState([]) // site members for @mention matching
  const [newMessage, setNewMessage] = useState('')
  const [urgent, setUrgent] = useState(false)
  const [userId, setUserId] = useState(null)
  const [recording, setRecording] = useState(false)
  const [translations, setTranslations] = useState({})
  const [translatingId, setTranslatingId] = useState(null)
  const [activeTab, setActiveTab] = useState('chat')
  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])
  const bottomRef = useRef(null)

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      setUserId(user?.id)

      const { data: siteData } = await supabase
        .from('sites')
        .select('id, name, address')
        .eq('id', siteId)
        .single()
      setSite(siteData)

      // Site members (for @mentions)
      const { data: memberRows } = await supabase
        .from('site_members')
        .select('profiles(id, full_name)')
        .eq('site_id', siteId)
      setMembers((memberRows || []).map((r) => r.profiles).filter(Boolean))

      // Existing messages
      const { data: msgs } = await supabase
        .from('messages')
        .select('id, content, type, sender_id, created_at, profiles(full_name), files(storage_path, file_type)')
        .eq('site_id', siteId)
        .order('created_at', { ascending: true })
      setMessages(msgs || [])

      // Mark messages from others as read
      const unread = (msgs || []).filter((m) => m.sender_id !== user.id)
      if (unread.length > 0) {
        await supabase.from('message_reads').upsert(
          unread.map((m) => ({ message_id: m.id, user_id: user.id })),
          { onConflict: 'message_id,user_id', ignoreDuplicates: true }
        )
      }

      // Read counts (others who've read each of MY messages)
      const myMsgIds = (msgs || []).filter((m) => m.sender_id === user.id).map((m) => m.id)
      if (myMsgIds.length > 0) {
        const { data: reads } = await supabase
          .from('message_reads')
          .select('message_id, user_id')
          .in('message_id', myMsgIds)
        const counts = {}
        for (const r of reads || []) {
          if (r.user_id === user.id) continue
          counts[r.message_id] = (counts[r.message_id] || 0) + 1
        }
        setReadCounts(counts)
      }

      // Calls with generated minutes
      const { data: callRows } = await supabase
        .from('calls')
        .select('id, started_at, ended_at, minutes, minutes_generated_at')
        .eq('site_id', siteId)
        .not('minutes', 'is', null)
        .order('started_at', { ascending: true })
      setCalls(callRows || [])

      // Daily logs with summaries
      const { data: logRows } = await supabase
        .from('daily_logs')
        .select('id, created_at, created_by, summary, profiles(full_name)')
        .eq('site_id', siteId)
        .not('summary', 'is', null)
        .order('created_at', { ascending: true })
      setDailyLogs(logRows || [])
    }
    init()

    const channel = supabase
      .channel(`site-${siteId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `site_id=eq.${siteId}` },
        (payload) => {
          setMessages((prev) => [...prev, payload.new])
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [siteId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, dailyLogs, calls])

  const handleTranslate = async (msg, langCode) => {
    setTranslatingId(msg.id)
    const result = await translateMessage(msg.id, msg.content, langCode)
    if (result) setTranslations((prev) => ({ ...prev, [msg.id]: result }))
    setTranslatingId(null)
  }

  // Parse @Name mentions against known site members
  const extractMentions = (text) => {
    const found = []
    for (const m of members) {
      if (m.id === userId) continue
      const tag = `@${m.full_name.split(' ')[0]}`
      if (text.toLowerCase().includes(tag.toLowerCase())) found.push(m.id)
    }
    return found
  }

  const sendMessage = async (e) => {
    e.preventDefault()
    if (!newMessage.trim()) return

    const { data: msg, error } = await supabase
      .from('messages')
      .insert({
        site_id: siteId,
        sender_id: userId,
        content: urgent ? `🚨 ${newMessage}` : newMessage,
        type: 'text',
      })
      .select()
      .single()

    if (!error && msg) {
      const mentioned = extractMentions(newMessage)
      if (mentioned.length > 0) {
        await supabase.from('message_mentions').insert(
          mentioned.map((uid) => ({
            message_id: msg.id,
            mentioned_user_id: uid,
            is_urgent: urgent,
          }))
        )
      }
      setNewMessage('')
      setUrgent(false)
    }
  }

  const handleFileUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return

    const filePath = `${siteId}/${Date.now()}_${file.name}`
    const { error: uploadError } = await supabase.storage
      .from('site-files')
      .upload(filePath, file)
    if (uploadError) {
      console.error(uploadError)
      return
    }

    const { data: msg, error: msgError } = await supabase
      .from('messages')
      .insert({ site_id: siteId, sender_id: userId, content: file.name, type: 'file' })
      .select()
      .single()

    if (!msgError && msg) {
      await supabase.from('files').insert({
        message_id: msg.id,
        storage_path: filePath,
        file_type: file.type.startsWith('image/') ? 'image' : 'other',
        file_name: file.name,
        uploaded_by: userId,
      })
    }
  }

  // --- Daily log voice recording ---
  const startRecording = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const recorder = new MediaRecorder(stream)
    audioChunksRef.current = []
    recorder.ondataavailable = (e) => audioChunksRef.current.push(e.data)
    recorder.onstop = async () => {
      const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' })
      await uploadDailyLog(blob)
      stream.getTracks().forEach((t) => t.stop())
    }
    recorder.start()
    mediaRecorderRef.current = recorder
    setRecording(true)
  }

  const stopRecording = () => {
    mediaRecorderRef.current?.stop()
    setRecording(false)
  }

  const uploadDailyLog = async (blob) => {
    const filePath = `daily-logs/${siteId}/${Date.now()}.webm`
    const { error: uploadError } = await supabase.storage
      .from('site-files')
      .upload(filePath, blob)
    if (uploadError) {
      console.error(uploadError)
      return
    }

    const { data: log, error: logError } = await supabase
      .from('daily_logs')
      .insert({ site_id: siteId, created_by: userId, voice_note_path: filePath })
      .select()
      .single()
    if (logError || !log) return

    const { data: pub } = supabase.storage.from('site-files').getPublicUrl(filePath)
    await supabase.functions.invoke('process-daily-log', {
      body: { logId: log.id, audioUrl: pub.publicUrl },
    })
  }

  // Combined chronological timeline
  const timeline = [
    ...messages.map((m) => ({ kind: 'message', ts: m.created_at, data: m })),
    ...calls.map((c) => ({ kind: 'minutes', ts: c.started_at, data: c })),
    ...dailyLogs.map((l) => ({ kind: 'dailylog', ts: l.created_at, data: l })),
  ].sort((a, b) => new Date(a.ts) - new Date(b.ts))

  return (
    <div className="site-feed">
      <div className="feed-header">
        <button className="feed-header-back" onClick={() => navigate(-1)}>←</button>
        <div className="feed-header-info">
          <h2>{site?.name}</h2>
          <p>{site?.address}</p>
        </div>
        <button
          className="call-btn"
          onClick={() => navigate(`/call?room=site-${siteId}&siteId=${siteId}`)}
        >
          📞 Call
        </button>
      </div>

      <div className="feed-tabs">
        {['chat', 'tasks', 'files', 'logs'].map((tab) => (
          <button
            key={tab}
            className={`feed-tab ${activeTab === tab ? 'active' : ''}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>

      {activeTab === 'tasks' ? (
        <TasksTab siteId={siteId} userId={userId} members={members} />
      ) : (
        <>
          <div className="messages">
        {timeline.map((item) => {
          if (item.kind === 'message') {
            const m = item.data
            const isUrgent = m.content?.startsWith('🚨')
            return (
              <div
                key={m.id}
                className={`message ${m.sender_id === userId ? 'mine' : ''} ${isUrgent ? 'urgent' : ''}`}
              >
                <div className="meta">
                  <strong>{m.profiles?.full_name || 'Team member'}</strong>
                  <span>{new Date(m.created_at).toLocaleTimeString()}</span>
                </div>
                {m.type === 'file' ? (
                  <FileAttachment messageId={m.id} file={m.files?.[0]} label={m.content} />
                ) : (
                  <div className="text-message">
                    {translations[m.id] || m.content}
                    {translations[m.id] && (
                      <span className="translated-badge"> (translated)</span>
                    )}
                  </div>
                )}
                {m.type === 'text' && m.sender_id !== userId && (
                  <div className="translate-row">
                    {translatingId === m.id ? (
                      <span className="translating">Translating...</span>
                    ) : (
                      <select
                        className="lang-select"
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) handleTranslate(m, e.target.value)
                        }}
                      >
                        <option value="" disabled>🌐 Translate</option>
                        {LANGUAGES.map((l) => (
                          <option key={l.code} value={l.code}>{l.label}</option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
                {m.sender_id === userId && readCounts[m.id] > 0 && (
                  <div className="seen-indicator">✓ Seen by {readCounts[m.id]}</div>
                )}
              </div>
            )
          }
          if (item.kind === 'minutes') {
            const c = item.data
            return (
              <div key={`call-${c.id}`} className="minutes-card">
                <div className="minutes-header">📋 Meeting minutes</div>
                <p>{c.minutes.summary}</p>
                {c.minutes.decisions?.length > 0 && (
                  <>
                    <strong>Decisions</strong>
                    <ul>{c.minutes.decisions.map((d, i) => <li key={i}>{d}</li>)}</ul>
                  </>
                )}
                {c.minutes.action_items?.length > 0 && (
                  <>
                    <strong>Action items</strong>
                    <ul>
                      {c.minutes.action_items.map((a, i) => (
                        <li key={i}>
                          {a.task}{a.owner ? ` — ${a.owner}` : ''}{a.due ? ` (due ${a.due})` : ''}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )
          }
          // dailylog
          const l = item.data
          return (
            <div key={`log-${l.id}`} className="minutes-card daily-log-card">
              <div className="minutes-header">🎙️ Daily log — {l.profiles?.full_name}</div>
              {l.summary?.progress && <p>{l.summary.progress}</p>}
              {l.summary?.issues?.length > 0 && (
                <>
                  <strong>Issues</strong>
                  <ul>{l.summary.issues.map((d, i) => <li key={i}>{d}</li>)}</ul>
                </>
              )}
              {l.summary?.next_steps?.length > 0 && (
                <>
                  <strong>Next steps</strong>
                  <ul>{l.summary.next_steps.map((d, i) => <li key={i}>{d}</li>)}</ul>
                </>
              )}
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      <form className="composer" onSubmit={sendMessage}>
        <label className="attach-btn">
          📎
          <input type="file" hidden onChange={handleFileUpload} />
        </label>
        <button
          type="button"
          className={`urgent-toggle ${urgent ? 'active' : ''}`}
          onClick={() => setUrgent((u) => !u)}
          title="Mark as urgent"
        >
          🚨
        </button>
        <input
          type="text"
          placeholder="Message the team... (@Name to mention)"
          value={newMessage}
          onChange={(e) => setNewMessage(e.target.value)}
        />
        <button
          type="button"
          className={`mic-btn ${recording ? 'recording' : ''}`}
          onClick={recording ? stopRecording : startRecording}
          title="Record daily log voice note"
        >
          {recording ? '⏹️' : '🎙️'}
        </button>
        <button type="submit" className="send-btn">Send</button>
      </form>
        </>
      )}
    </div>
  )
}
