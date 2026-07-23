import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

export default function Admin() {
  const [profile, setProfile] = useState(null)
  const [sites, setSites] = useState([])
  const [members, setMembers] = useState([])
  const [newSiteName, setNewSiteName] = useState('')
  const [newSiteAddress, setNewSiteAddress] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteName, setInviteName] = useState('')
  const [message, setMessage] = useState(null)

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      const { data: p } = await supabase
        .from('profiles')
        .select('id, company_id, role, full_name')
        .eq('id', user.id)
        .single()
      setProfile(p)
      if (p) {
        await loadSites(p.company_id)
        await loadMembers(p.company_id)
      }
    }
    init()
  }, [])

  const loadSites = async (companyId) => {
    const { data } = await supabase
      .from('sites')
      .select('id, name, address, status')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
    setSites(data || [])
  }

  const loadMembers = async (companyId) => {
    const { data } = await supabase
      .from('profiles')
      .select('id, full_name, role')
      .eq('company_id', companyId)
    setMembers(data || [])
  }

  const createSite = async (e) => {
    e.preventDefault()
    if (!newSiteName.trim()) return
    const { error } = await supabase.from('sites').insert({
      company_id: profile.company_id,
      name: newSiteName,
      address: newSiteAddress,
      status: 'active',
    })
    if (error) {
      setMessage(error.message)
    } else {
      setNewSiteName('')
      setNewSiteAddress('')
      await loadSites(profile.company_id)
      setMessage('Site created.')
    }
  }

  const archiveSite = async (siteId) => {
    await supabase.from('sites').update({ status: 'archived' }).eq('id', siteId)
    await loadSites(profile.company_id)
  }

  // Invite a team member: sends a magic-link sign-up email. The new user's
  // `profiles` row (with company_id) should be created via a Postgres
  // trigger on auth.users insert, or by an admin-only Edge Function that
  // also accepts company_id/role. Simplest MVP path shown here assumes a
  // trigger sets a default company_id - adjust to your auth flow.
  const inviteMember = async (e) => {
    e.preventDefault()
    if (!inviteEmail.trim()) return

    const { error } = await supabase.auth.signInWithOtp({
      email: inviteEmail,
      options: { data: { full_name: inviteName, company_id: profile.company_id } },
    })

    if (error) {
      setMessage(error.message)
    } else {
      setInviteEmail('')
      setInviteName('')
      setMessage(`Invite sent to ${inviteEmail}. They'll appear in Team once they log in.`)
    }
  }

  const toggleSiteMember = async (siteId, userId, isMember) => {
    if (isMember) {
      await supabase.from('site_members').delete().eq('site_id', siteId).eq('user_id', userId)
    } else {
      await supabase.from('site_members').insert({ site_id: siteId, user_id: userId })
    }
  }

  if (!profile) return <div className="loading">Loading...</div>
  if (profile.role !== 'admin') {
    return <div className="auth-container"><p>Admin access only.</p></div>
  }

  return (
    <div className="site-list admin-page">
      <h1>Admin</h1>
      {message && <p className="info-msg">{message}</p>}

      <section>
        <h2>Create job site</h2>
        <form onSubmit={createSite} className="admin-form">
          <input
            placeholder="Site name (e.g. Riverside HVAC install)"
            value={newSiteName}
            onChange={(e) => setNewSiteName(e.target.value)}
          />
          <input
            placeholder="Address"
            value={newSiteAddress}
            onChange={(e) => setNewSiteAddress(e.target.value)}
          />
          <button type="submit">Create site</button>
        </form>
      </section>

      <section>
        <h2>Invite team member</h2>
        <form onSubmit={inviteMember} className="admin-form">
          <input
            placeholder="Full name"
            value={inviteName}
            onChange={(e) => setInviteName(e.target.value)}
          />
          <input
            type="email"
            placeholder="Email"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
          />
          <button type="submit">Send invite</button>
        </form>
      </section>

      <section>
        <h2>Sites &amp; crew assignment</h2>
        {sites.map((site) => (
          <div key={site.id} className="admin-site-card">
            <div className="admin-site-header">
              <strong>{site.name}</strong>
              {site.status === 'active' && (
                <button className="link-btn" onClick={() => archiveSite(site.id)}>
                  Archive
                </button>
              )}
              {site.status === 'archived' && <span className="badge">Archived</span>}
            </div>
            <p className="muted">{site.address}</p>
            <div className="member-toggle-list">
              {members.map((m) => (
                <MemberToggle key={m.id} site={site} member={m} onToggle={toggleSiteMember} />
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  )
}

function MemberToggle({ site, member, onToggle }) {
  const [isMember, setIsMember] = useState(null)

  useEffect(() => {
    const check = async () => {
      const { data } = await supabase
        .from('site_members')
        .select('user_id')
        .eq('site_id', site.id)
        .eq('user_id', member.id)
        .maybeSingle()
      setIsMember(!!data)
    }
    check()
  }, [site.id, member.id])

  if (isMember === null) return null

  return (
    <label className="member-toggle">
      <input
        type="checkbox"
        checked={isMember}
        onChange={() => {
          onToggle(site.id, member.id, isMember)
          setIsMember(!isMember)
        }}
      />
      {member.full_name}
    </label>
  )
}
