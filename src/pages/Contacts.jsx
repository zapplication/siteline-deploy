import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { useNavigate } from 'react-router-dom'

export default function Contacts() {
  const [contacts, setContacts] = useState([])
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()

  useEffect(() => {
    const fetchContacts = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data: myProfile } = await supabase
        .from('profiles')
        .select('company_id')
        .eq('id', user.id)
        .single()
      if (!myProfile) return
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, role')
        .eq('company_id', myProfile.company_id)
        .neq('id', user.id)
      if (!error) setContacts(data)
      setLoading(false)
    }
    fetchContacts()
  }, [])

  if (loading) return <div className="loading">Loading team...</div>

  const initials = (name) => name?.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2) || '?'

  return (
    <div className="site-list">
      <div className="page-header">
        <h1><span className="amber-stripe" />Team</h1>
      </div>
      {contacts.length === 0 && (
        <div className="empty-state">
          <div className="empty-icon">👷</div>
          <p>No team members yet.<br />Invite crew from the Admin tab.</p>
        </div>
      )}
      {contacts.map((c) => (
        <div key={c.id} className="contact-card" onClick={() => navigate(`/dm/${c.id}`)}>
          <div className="avatar">{initials(c.full_name)}</div>
          <div className="contact-info">
            <h3>{c.full_name}</h3>
            <p>{c.role}</p>
          </div>
          <span className="site-card-arrow">›</span>
        </div>
      ))}
    </div>
  )
}
