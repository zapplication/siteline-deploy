import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

// Renders a file message: inline image (tap to open full size) or a link for
// other file types. Falls back to fetching the file row for messages that
// arrived via the realtime subscription (which don't include the join).
export default function FileAttachment({ messageId, file, label }) {
  const [path, setPath] = useState(file?.storage_path || null)
  const [type, setType] = useState(file?.file_type || null)

  useEffect(() => {
    if (path) return
    let active = true
    supabase
      .from('files')
      .select('storage_path, file_type')
      .eq('message_id', messageId)
      .maybeSingle()
      .then(({ data }) => {
        if (active && data) {
          setPath(data.storage_path)
          setType(data.file_type)
        }
      })
    return () => { active = false }
  }, [messageId, path])

  if (!path) return <div className="file-message">📎 {label}</div>

  const { data } = supabase.storage.from('site-files').getPublicUrl(path)
  const url = data.publicUrl

  if (type === 'image') {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="file-message">
        <img src={url} alt={label} className="feed-image" />
      </a>
    )
  }

  return (
    <a href={url} target="_blank" rel="noreferrer" className="file-message">
      📎 {label}
    </a>
  )
}
