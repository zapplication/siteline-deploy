import { useEffect, useState, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import FileAttachment from '../components/FileAttachment'

export default function DirectMessage() {
  const { userId: otherUserId } = useParams()
  const navigate = useNavigate()
  const [otherUser, setOtherUser] = useState(null)
  const [messages, setMessages] = useState([])
  const [newMessage, setNewMessage] = useState('')
  const [userId, setUserId] = useState(null)
  const bottomRef = useRef(null)

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      setUserId(user.id)

      const { data: other } = await supabase
        .from('profiles')
        .select('id, full_name')
        .eq('id', otherUserId)
        .single()
      setOtherUser(other)

      // Messages between the two users (either direction)
      const { data: msgs } = await supabase
        .from('messages')
        .select('id, content, type, sender_id, recipient_id, created_at, files(storage_path, file_type)')
        .is('site_id', null)
        .or(
          `and(sender_id.eq.${user.id},recipient_id.eq.${otherUserId}),and(sender_id.eq.${otherUserId},recipient_id.eq.${user.id})`
        )
        .order('created_at', { ascending: true })
      setMessages(msgs || [])
    }
    init()

    // Realtime: subscribe to inserts and filter client-side for this conversation
    const channel = supabase
      .channel(`dm-${otherUserId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const m = payload.new
          if (m.site_id) return
          const isThisConvo =
            (m.sender_id === userId && m.recipient_id === otherUserId) ||
            (m.sender_id === otherUserId && m.recipient_id === userId)
          if (isThisConvo) setMessages((prev) => [...prev, m])
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otherUserId, userId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const sendMessage = async (e) => {
    e.preventDefault()
    if (!newMessage.trim()) return

    const { error } = await supabase.from('messages').insert({
      recipient_id: otherUserId,
      sender_id: userId,
      content: newMessage,
      type: 'text',
    })

    if (!error) setNewMessage('')
  }

  const handleFileUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return

    const filePath = `dm/${[userId, otherUserId].sort().join('_')}/${Date.now()}_${file.name}`
    const { error: uploadError } = await supabase.storage
      .from('site-files')
      .upload(filePath, file)

    if (uploadError) {
      console.error(uploadError)
      return
    }

    const { data: msg, error: msgError } = await supabase
      .from('messages')
      .insert({
        recipient_id: otherUserId,
        sender_id: userId,
        content: file.name,
        type: 'file',
      })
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

  return (
    <div className="site-feed">
      <header>
        <div className="header-row">
          <h2>{otherUser?.full_name}</h2>
          <button
            className="call-btn"
            onClick={() => {
              const room = `dm-${[userId, otherUserId].sort().join('-')}`
              navigate(`/call?room=${room}`)
            }}
          >
            📞 Call
          </button>
        </div>
      </header>

      <div className="messages">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`message ${msg.sender_id === userId ? 'mine' : ''}`}
          >
            <div className="meta">
              <span>{new Date(msg.created_at).toLocaleTimeString()}</span>
            </div>
            {msg.type === 'file' ? (
              <FileAttachment messageId={msg.id} file={msg.files?.[0]} label={msg.content} />
            ) : (
              <div className="text-message">{msg.content}</div>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <form className="composer" onSubmit={sendMessage}>
        <label className="attach-btn">
          📎
          <input type="file" hidden onChange={handleFileUpload} />
        </label>
        <input
          type="text"
          placeholder="Message..."
          value={newMessage}
          onChange={(e) => setNewMessage(e.target.value)}
        />
        <button type="submit">Send</button>
      </form>
    </div>
  )
}
