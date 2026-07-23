import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { useNavigate } from 'react-router-dom'

export default function SiteList() {
  const [sites, setSites] = useState([])
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()

  useEffect(() => {
    const fetchSites = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data, error } = await supabase
        .from('site_members')
        .select('sites(id, name, address, status)')
        .eq('user_id', user.id)
      if (!error) {
        setSites(data.map((r) => r.sites).filter((s) => s?.status === 'active'))
      }
      setLoading(false)
    }
    fetchSites()
  }, [])

  if (loading) return <div className="loading">Loading sites...</div>

  return (
    <div className="site-list">
      <div className="page-header">
        <h1><span className="amber-stripe" />My Sites</h1>
      </div>
      {sites.length === 0 && (
        <div className="empty-state">
          <div className="empty-icon">🏗️</div>
          <p>No active sites assigned yet.<br />Ask your admin to add you to a site.</p>
        </div>
      )}
      {sites.map((site) => (
        <div
          key={site.id}
          className="site-card"
          onClick={() => navigate(`/site/${site.id}`)}
        >
          <div className="site-icon">🏗️</div>
          <div className="site-card-body">
            <h3>{site.name}</h3>
            <p>{site.address}</p>
          </div>
          <span className="site-card-arrow">›</span>
        </div>
      ))}
    </div>
  )
}
